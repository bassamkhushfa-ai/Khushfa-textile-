"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const sale=require("../js/employee-sale-operation-v2.js");

function fakeSdk(initial){
  const store=new Map(Object.entries(initial||{}));
  const stats={sets:[],updates:[]};
  const sdk={
    doc:function(db){return Array.prototype.slice.call(arguments,1).join("/");},
    serverTimestamp:function(){return "SERVER_TIME";},
    runTransaction:async function(db,callback){
      const staged=new Map();
      const tx={
        get:async function(ref){const value=staged.has(ref)?staged.get(ref):store.get(ref);return {exists:()=>value!==undefined,data:()=>value};},
        update:function(ref,patch){const old=staged.has(ref)?staged.get(ref):store.get(ref);if(!old)throw new Error("missing");staged.set(ref,Object.assign({},old,patch));stats.updates.push(ref);},
        set:function(ref,value){staged.set(ref,value);stats.sets.push(ref);}
      };
      const result=await callback(tx);
      staged.forEach((v,k)=>store.set(k,v));
      return result;
    }
  };
  return {sdk:sdk,store:store,stats:stats};
}
function input(fake,overrides){
  return Object.assign({
    db:{},sdk:fake.sdk,workspaceId:"ws1",saleId:"sale-v2-1",
    operationId:"op-v2-1",actorUid:"employee-1",
    sale:{
      saleNo:"V2-101",date:"2026-12-22",kind:"rt",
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
function seed(){return {
  "workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:10},
  "workspaces/ws1/inventory/fabric-2/rolls/roll-2":{quantity:4}
};}

test("V2 commits one sale document, one retry receipt, and one update per affected roll",async()=>{
  const fake=fakeSdk(seed());
  const result=await sale.apply(input(fake));
  assert.equal(result.status,"applied");
  assert.equal(result.total,65);
  assert.equal(result.lines,4);
  assert.equal(result.rolls,2);
  assert.equal(fake.store.get("workspaces/ws1/inventory/fabric-1/rolls/roll-1").quantity,5);
  assert.equal(fake.store.get("workspaces/ws1/inventory/fabric-2/rolls/roll-2").quantity,3);
  const invoice=fake.store.get("workspaces/ws1/sales/sale-v2-1");
  assert.equal(invoice.schemaVersion,2);
  assert.equal(invoice.lines.length,4);
  assert.deepEqual(invoice.stockChanges,[
    {itemId:"fabric-1",rollId:"roll-1",quantityDelta:-5},
    {itemId:"fabric-2",rollId:"roll-2",quantityDelta:-1}
  ]);
  assert.equal("eventIds" in invoice,false);
  assert.equal(fake.store.has("workspaces/ws1/stockEvents/sale_op-v2-1"),false);
  assert.equal(fake.store.get("workspaces/ws1/operationReceipts/op-v2-1").payloadHash,invoice.payloadHash);
  assert.equal(fake.stats.sets.length,2);
  assert.equal(fake.stats.updates.length,2);
  assert.equal(invoice.lines.some(line=>"cost" in line||"buy" in line||"profit" in line),false);
});

test("repeated lines for one roll aggregate into one stock change and one update",async()=>{
  const fake=fakeSdk({"workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:12}});
  const req=input(fake,{sale:{saleNo:"V2-102",date:"2026-12-22",kind:"rt",paid:50,lines:[
    {lineId:"a",itemId:"fabric-1",rollId:"roll-1",itemName:"Fabric",quantity:2,unitPrice:10},
    {lineId:"b",itemId:"fabric-1",rollId:"roll-1",itemName:"Fabric",quantity:3,unitPrice:10}
  ]}});
  const result=await sale.apply(req);
  assert.equal(result.rolls,1);
  assert.equal(fake.store.get("workspaces/ws1/inventory/fabric-1/rolls/roll-1").quantity,7);
  assert.equal(fake.store.get("workspaces/ws1/sales/sale-v2-1").stockChanges.length,1);
  assert.equal(fake.stats.updates.length,1);
});

test("identical retry is idempotent and does not deduct stock twice",async()=>{
  const fake=fakeSdk(seed()),req=input(fake);
  await sale.apply(req);
  const retry=await sale.apply(req);
  assert.equal(retry.status,"already-applied");
  assert.equal(fake.store.get("workspaces/ws1/inventory/fabric-1/rolls/roll-1").quantity,5);
  assert.equal(fake.stats.updates.length,2);
});

test("operation ID collision with changed payload is rejected",async()=>{
  const fake=fakeSdk(seed()),req=input(fake);
  await sale.apply(req);
  const changed=input(fake,{sale:Object.assign({},req.sale,{discount:4,paid:66})});
  await assert.rejects(()=>sale.apply(changed),{code:"operation-id-conflict"});
});

test("insufficient stock aborts invoice, receipt, and all roll updates",async()=>{
  const fake=fakeSdk({
    "workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:4},
    "workspaces/ws1/inventory/fabric-2/rolls/roll-2":{quantity:4}
  });
  await assert.rejects(()=>sale.apply(input(fake)),{code:"insufficient-stock"});
  assert.equal(fake.store.has("workspaces/ws1/sales/sale-v2-1"),false);
  assert.equal(fake.store.has("workspaces/ws1/operationReceipts/op-v2-1"),false);
  assert.equal(fake.stats.updates.length,0);
});

test("missing roll aborts the complete operation",async()=>{
  const fake=fakeSdk({"workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:10}});
  await assert.rejects(()=>sale.apply(input(fake)),{code:"roll-not-found"});
  assert.equal(fake.store.has("workspaces/ws1/sales/sale-v2-1"),false);
  assert.equal(fake.stats.updates.length,0);
});

test("external-only sale writes no stock changes",async()=>{
  const fake=fakeSdk();
  const req=input(fake,{sale:{saleNo:"V2-103",date:"2026-12-22",kind:"rt",paid:14,lines:[
    {lineId:"external",itemName:"Made-to-order",quantity:2,unitPrice:7,external:true}
  ]}});
  const result=await sale.apply(req);
  assert.equal(result.rolls,0);
  assert.deepEqual(fake.store.get("workspaces/ws1/sales/sale-v2-1").stockChanges,[]);
  assert.equal(fake.stats.updates.length,0);
});

test("invoice document contains no purchase cost, profit, or private account fields",async()=>{
  const fake=fakeSdk(seed());
  await sale.apply(input(fake));
  const invoice=fake.store.get("workspaces/ws1/sales/sale-v2-1");
  for(const key of ["cost","buy","profit","accountBalance","customerCredit","purchaseCost"])assert.equal(key in invoice,false);
});
