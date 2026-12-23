"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const purchase=require("../js/employee-purchase-operation.js");
function fakeSdk(initial,options){
 options=options||{};
 const store=new Map(Object.entries(initial||{}));
 const sdk={
  doc:function(db){return Array.prototype.slice.call(arguments,1).join("/");},
  serverTimestamp:function(){return "SERVER_TIME";},
  runTransaction:async function(db,callback){
   const staged=new Map();
   const tx={
    get:async function(ref){
     if(options.denyPrivatePurchaseReads&&String(ref).indexOf("/purchaseIntake/")!==-1)
      throw Object.assign(new Error("Employee cannot read private purchase records"),{code:"permission-denied"});
     const v=staged.has(ref)?staged.get(ref):store.get(ref);
     return {exists:()=>v!==undefined,data:()=>v};
    },
    update:function(ref,patch){const old=staged.has(ref)?staged.get(ref):store.get(ref);if(!old)throw new Error("missing");staged.set(ref,Object.assign({},old,patch));},
    set:function(ref,value){staged.set(ref,value);}
   };
   const result=await callback(tx);staged.forEach((v,k)=>store.set(k,v));return result;
  }
 };
 return {sdk,store};
}
function request(fake,overrides){
 return Object.assign({db:{},sdk:fake.sdk,workspaceId:"ws1",purchaseId:"purchase-1",operationId:"op-1",actorUid:"employee-1",purchase:{
  invoiceNo:"P-100",supplier:"Supplier",date:"2026-12-22",note:"Incoming fabric",
  lines:[
   {lineId:"l1",itemId:"fabric-1",rollId:"roll-1",itemName:"Curtain fabric",quantity:3,unitCost:2.5,warehouse:"1"},
   {lineId:"l2",itemId:"fabric-1",rollId:"roll-1",itemName:"Curtain fabric",quantity:2,unitCost:2.5,warehouse:"1"},
   {lineId:"l3",itemId:"fabric-2",rollId:"roll-2",itemName:"Upholstery",quantity:4,unitCost:3,warehouse:"2"}
  ]
 }},overrides||{});
}
function seed(){return {"workspaces/ws1/inventory/fabric-1/rolls/roll-1":{quantity:5,name:"Roll 1",warehouse:"1"},"workspaces/ws1/inventory/fabric-2/rolls/roll-2":{quantity:2,name:"Roll 2",warehouse:"2"}};}
test("purchase header, private lines, roll increases, events and receipt commit together",async()=>{
 const f=fakeSdk(seed()),result=await purchase.apply(request(f));
 assert.equal(result.status,"applied");assert.equal(result.lines,3);assert.equal(result.rolls,2);assert.equal("total" in result,false);
 assert.equal(f.store.get("workspaces/ws1/inventory/fabric-1/rolls/roll-1").quantity,10);
 assert.equal(f.store.get("workspaces/ws1/inventory/fabric-2/rolls/roll-2").quantity,6);
 const header=f.store.get("workspaces/ws1/purchaseIntake/purchase-1");
 assert.equal(header.actorUid,"employee-1");assert.equal("totalCost" in header,false);assert.equal("profit" in header,false);
 assert.equal(f.store.get("workspaces/ws1/purchaseIntake/purchase-1/lines/l1").unitCost,2.5);
 assert.equal(f.store.get("workspaces/ws1/stockEvents/purchase_op-1_1").purchaseId,"purchase-1");
 assert.equal(f.store.get("workspaces/ws1/operationReceipts/op-1").payloadHash.length>0,true);
});
test("identical retry never adds stock twice",async()=>{
 const f=fakeSdk(seed()),req=request(f);await purchase.apply(req);const again=await purchase.apply(req);
 assert.equal(again.status,"already-applied");assert.equal(f.store.get("workspaces/ws1/inventory/fabric-1/rolls/roll-1").quantity,10);
});
test("changed payload with same operation ID is rejected",async()=>{
 const f=fakeSdk(seed()),req=request(f);await purchase.apply(req);
 const changed=request(f,{purchase:Object.assign({},req.purchase,{supplier:"Other"})});
 await assert.rejects(()=>purchase.apply(changed),{code:"operation-id-conflict"});
});
test("missing roll rejects entire purchase without partial writes",async()=>{
 const f=fakeSdk(seed()),req=request(f);req.purchase.lines[0].rollId="missing";
 await assert.rejects(()=>purchase.apply(req),{code:"roll-not-found"});
 assert.equal(f.store.get("workspaces/ws1/inventory/fabric-2/rolls/roll-2").quantity,2);
 assert.equal(f.store.has("workspaces/ws1/purchaseIntake/purchase-1"),false);
 assert.equal(f.store.has("workspaces/ws1/operationReceipts/op-1"),false);
});
test("purchase cannot receive stock into a warehouse different from the selected roll",async()=>{
 const f=fakeSdk(seed()),req=request(f);
 req.purchase.lines[0].warehouse="2";
 await assert.rejects(()=>purchase.apply(req),{code:"warehouse-mismatch"});
 assert.equal(f.store.get("workspaces/ws1/inventory/fabric-1/rolls/roll-1").quantity,5);
 assert.equal(f.store.has("workspaces/ws1/purchaseIntake/purchase-1"),false);
});
test("duplicate line IDs and invalid purchase fields are rejected",()=>{
 const f=fakeSdk(seed()),req=request(f);req.purchase.lines[1].lineId="l1";
 assert.throws(()=>purchase.prepare(req),{code:"duplicate-line-id"});
 const fresh=request(f),bad=request(f,{purchase:Object.assign({},fresh.purchase,{invoiceNo:""})});
 assert.throws(()=>purchase.prepare(bad),{code:"invalid-header"});
});
test("purchase line data contains unit cost but header and stock events do not",()=>{
 const f=fakeSdk(seed()),p=purchase.prepare(request(f));
 assert.equal("unitCost" in p.lines[0],true);assert.equal("unitCost" in p,false);assert.equal("cost" in p,false);assert.equal("profit" in p,false);
});

test("purchase transaction rejects more than eight lines",()=>{
 const f=fakeSdk(seed()),req=request(f);
 req.purchase.lines=Array.from({length:9},(_,i)=>({
  lineId:"line"+i,itemId:"fabric-1",rollId:"roll-1",
  itemName:"Curtain fabric",quantity:1,unitCost:1,warehouse:"1"
 }));
 assert.throws(()=>purchase.prepare(req),{code:"invalid-lines"});
});

test("purchase adapter never reads private purchase headers or cost lines",async()=>{
 const f=fakeSdk(seed(),{denyPrivatePurchaseReads:true});
 const result=await purchase.apply(request(f));
 assert.equal(result.status,"applied");
 assert.equal(f.store.get("workspaces/ws1/purchaseIntake/purchase-1").actorUid,"employee-1");
 assert.equal(f.store.get("workspaces/ws1/purchaseIntake/purchase-1/lines/l1").unitCost,2.5);
});
