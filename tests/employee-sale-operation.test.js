"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const sale=require("../js/employee-sale-operation.js");

function fakeSdk(initial){
  const store=new Map(Object.entries(initial||{}));
  const sdk={
    doc:function(db){return Array.prototype.slice.call(arguments,1).join("/");},
    serverTimestamp:function(){return "SERVER_TIME";},
    runTransaction:async function(db,callback){
      const staged=new Map();
      const tx={
        get:async function(ref){const value=staged.has(ref)?staged.get(ref):store.get(ref);return {exists:()=>value!==undefined,data:()=>value};},
        update:function(ref,patch){const old=staged.has(ref)?staged.get(ref):store.get(ref);if(!old)throw new Error("missing");staged.set(ref,Object.assign({},old,patch));},
        set:function(ref,value){staged.set(ref,value);}
      };
      const result=await callback(tx);
      staged.forEach((v,k)=>store.set(k,v));
      return result;
    }
  };
  return {sdk:sdk,store:store};
}
function input(fake,overrides){
  return Object.assign({
    db:{},sdk:fake.sdk,workspaceId:"ws1",saleId:"sale-1",
    operationId:"op-1",actorUid:"employee-1",
    sale:{
      saleNo:"101",date:"2026-12-22",kind:"rt",
      customerName:"Walk-in",discount:5,paid:65,
      lines:[
        {lineId:"l1",itemId:"fabric-1",rollId:"roll-1",itemName:"Curtain fabric",quantity:3,unitPrice:10},
        {lineId:"l2",itemId:"fabric-1",rollId:"roll-1",itemName:"Curtain fabric",quantity:2,unitPrice:10},
        {lineId:"l3",itemId:"fabric-2",rollId:"roll-2",itemName:"Upholstery",quantity:1,unitPrice:15},
        {lineId:"l4",itemName:"External accessory",quantity:1,unitPrice:5,external:true}
      ]
    }
  },overrides||{});
}

test("sale is committed with lines, aggregated roll deductions, events and receipt",async()=>{
  const fake=fakeSdk({
    "workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:10},
    "workspaces/ws1/inventory/fabric-2/rolls/roll-2":{quantity:4}
  });
  const result=await sale.apply(input(fake));
  assert.equal(result.status,"applied");
  assert.equal(result.total,65);
  assert.equal(result.lines,4);
  assert.equal(result.rolls,2);
  assert.equal(fake.store.get("workspaces/ws1/inventory/fabric-1/rolls/roll-1").quantity,5);
  assert.equal(fake.store.get("workspaces/ws1/inventory/fabric-2/rolls/roll-2").quantity,3);
  const event=fake.store.get("workspaces/ws1/stockEvents/sale_op-1");
  assert.equal(event.kind,"sale");
  assert.deepEqual(event.changes,[
    {itemId:"fabric-1",rollId:"roll-1",quantityDelta:-5},
    {itemId:"fabric-2",rollId:"roll-2",quantityDelta:-1}
  ]);
  const header=fake.store.get("workspaces/ws1/sales/sale-1");
  assert.equal(header.lines[3].external,true);
  assert.equal(fake.store.has("workspaces/ws1/sales/sale-1/lines/l4"),false);
  assert.equal(header.gross,70);
  assert.equal(header.total,65);
  assert.equal(header.actorUid,"employee-1");
  assert.equal("cost" in header,false);
  assert.equal("profit" in header,false);
  assert.equal(fake.store.get("workspaces/ws1/operationReceipts/op-1").payloadHash.length>0,true);
});

test("retry with identical operation ID and payload does not deduct stock twice",async()=>{
  const fake=fakeSdk({"workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:10},"workspaces/ws1/inventory/fabric-2/rolls/roll-2":{quantity:4}});
  const req=input(fake);
  await sale.apply(req);
  const retry=await sale.apply(req);
  assert.equal(retry.status,"already-applied");
  assert.equal(fake.store.get("workspaces/ws1/inventory/fabric-1/rolls/roll-1").quantity,5);
  assert.equal(fake.store.get("workspaces/ws1/inventory/fabric-2/rolls/roll-2").quantity,3);
});

test("reusing operation ID with changed invoice payload is rejected",async()=>{
  const fake=fakeSdk({"workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:10},"workspaces/ws1/inventory/fabric-2/rolls/roll-2":{quantity:4}});
  const req=input(fake);
  await sale.apply(req);
  const changed=input(fake,{sale:Object.assign({},req.sale,{discount:4,paid:66})});
  await assert.rejects(()=>sale.apply(changed),{code:"operation-id-conflict"});
});

test("insufficient stock rejects the whole invoice without partial writes",async()=>{
  const fake=fakeSdk({"workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:4},"workspaces/ws1/inventory/fabric-2/rolls/roll-2":{quantity:4}});
  await assert.rejects(()=>sale.apply(input(fake)),{code:"insufficient-stock"});
  assert.equal(fake.store.get("workspaces/ws1/inventory/fabric-1/rolls/roll-1").quantity,4);
  assert.equal(fake.store.has("workspaces/ws1/sales/sale-1"),false);
  assert.equal(fake.store.has("workspaces/ws1/operationReceipts/op-1"),false);
});

test("sale without inventory lines is supported without roll deductions",async()=>{
  const fake=fakeSdk({});
  const req=input(fake,{sale:{saleNo:"102",date:"2026-12-22",kind:"rt",paid:14,lines:[{lineId:"external-1",itemName:"Made-to-order",quantity:2,unitPrice:7,external:true}]}});
  const result=await sale.apply(req);
  assert.equal(result.status,"applied");
  assert.equal(result.rolls,0);
  assert.equal(fake.store.has("workspaces/ws1/stockEvents/sale_op-1"),false);
  assert.equal(fake.store.get("workspaces/ws1/sales/sale-1").total,14);
});

test("invalid discounts, negative payments and invalid line totals are rejected",async()=>{
  const fake=fakeSdk({"workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:10},"workspaces/ws1/inventory/fabric-2/rolls/roll-2":{quantity:4}});
  assert.throws(()=>sale.apply(input(fake,{sale:Object.assign({},input(fake).sale,{discount:999})})),{code:"invalid-discount"});
  assert.throws(()=>sale.apply(input(fake,{sale:Object.assign({},input(fake).sale,{paid:-1})})),{code:"invalid-paid"});
  assert.throws(()=>sale.apply(input(fake,{sale:Object.assign({},input(fake).sale,{paid:64})})),{code:"employee-credit-unavailable"});
  const bad= input(fake);
  bad.sale.lines[0].lineTotal=999;
  assert.throws(()=>sale.apply(bad),{code:"invalid-line-total"});
});

test("duplicate line IDs inside one invoice are rejected",()=>{
  const fake=fakeSdk({});
  const req=input(fake);
  req.sale.lines[1].lineId=req.sale.lines[0].lineId;
  assert.throws(()=>sale.prepare(req),{code:"duplicate-line-id"});
});

test("sale header and line documents do not include purchase cost or profit fields",()=>{
  const fake=fakeSdk({});
  const prepared=sale.prepare(input(fake));
  assert.equal(prepared.lines.some(x=>"cost" in x),false);
  assert.equal(prepared.lines.some(x=>"buy" in x),false);
  assert.equal("cost" in prepared,false);
  assert.equal("profit" in prepared,false);
});


test("sale protocol caps invoices at four lines for Rules-backed validation",()=>{
  const fake=fakeSdk({});
  const req=input(fake);
  req.sale.lines=Array.from({length:5},(_,i)=>({
    lineId:"line-"+i,itemName:"External "+i,quantity:1,unitPrice:1,external:true
  }));
  assert.throws(()=>sale.prepare(req),{code:"invalid-lines"});
});

test("sale payload hash includes all invoice values and line data",()=>{
  const fake=fakeSdk({});
  const original=sale.prepare(input(fake));
  const changed=input(fake,{sale:Object.assign({},input(fake).sale,{discount:4,paid:66})});
  const revised=sale.prepare(changed);
  assert.notEqual(original.payloadHash,revised.payloadHash);
  assert.equal(original.gross,70);
  assert.equal(original.total,65);
});


test("external sale lines never reference inventory rolls or create stock events",async()=>{
  const fake=fakeSdk({});
  const req=input(fake,{sale:{
    saleNo:"103",date:"2026-12-22",kind:"rt",paid:4.17,
    lines:[{lineId:"external-only",itemName:"Made-to-order",quantity:1.25,unitPrice:3.333,external:true}]
  }});
  const prepared=sale.prepare(req);
  assert.equal(prepared.lines[0].lineTotal,4.17);
  assert.equal("itemId" in prepared.lines[0],false);
  assert.equal("rollId" in prepared.lines[0],false);
  assert.equal(prepared.rolls.length,0);
  const result=await sale.apply(req);
  assert.equal(result.rolls,0);
  assert.equal(fake.store.get("workspaces/ws1/sales/sale-1").gross,4.17);
});
