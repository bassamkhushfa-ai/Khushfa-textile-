"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const stock=require("../js/employee-stock-operation.js");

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

test("stock operation applies roll update and event together",async()=>{
  const fake=fakeSdk({"workspaces/ws/inventory/item/rolls/roll":{quantity:8}});
  const input={db:{},sdk:fake.sdk,workspaceId:"ws",itemId:"item",rollId:"roll",eventId:"op-1",actorUid:"employee",kind:"in",quantityDelta:3};
  const result=await stock.apply(input);
  assert.equal(result.status,"applied");
  assert.equal(result.newQuantity,11);
  assert.equal(fake.store.get("workspaces/ws/inventory/item/rolls/roll").lastEventId,"op-1");
  assert.equal(fake.store.get("workspaces/ws/stockEvents/op-1").quantityDelta,3);
});

test("retry with the same operation ID is idempotent",async()=>{
  const fake=fakeSdk({"workspaces/ws/inventory/item/rolls/roll":{quantity:8}});
  const input={db:{},sdk:fake.sdk,workspaceId:"ws",itemId:"item",rollId:"roll",eventId:"op-1",actorUid:"employee",kind:"in",quantityDelta:3};
  await stock.apply(input);
  const retry=await stock.apply(input);
  assert.equal(retry.status,"already-applied");
  assert.equal(fake.store.get("workspaces/ws/inventory/item/rolls/roll").quantity,11);
});

test("reusing an operation ID for a different change is rejected",async()=>{
  const fake=fakeSdk({"workspaces/ws/inventory/item/rolls/roll":{quantity:8}});
  const base={db:{},sdk:fake.sdk,workspaceId:"ws",itemId:"item",rollId:"roll",eventId:"op-1",actorUid:"employee",kind:"in",quantityDelta:3};
  await stock.apply(base);
  await assert.rejects(()=>stock.apply(Object.assign({},base,{quantityDelta:2})),{code:"operation-id-conflict"});
});

test("employee cannot use the receipt adapter for outgoing stock",async()=>{
  const fake=fakeSdk({"workspaces/ws/inventory/item/rolls/roll":{quantity:2}});
  const input={db:{},sdk:fake.sdk,workspaceId:"ws",itemId:"item",rollId:"roll",eventId:"op-1",actorUid:"employee",kind:"out",quantityDelta:-3};
  assert.throws(()=>stock.apply(input),{code:"invalid-kind"});
  assert.equal(fake.store.get("workspaces/ws/inventory/item/rolls/roll").quantity,2);
});

test("direction and nonzero quantity are validated",async()=>{
  const fake=fakeSdk({"workspaces/ws/inventory/item/rolls/roll":{quantity:2}});
  const input={db:{},sdk:fake.sdk,workspaceId:"ws",itemId:"item",rollId:"roll",eventId:"op-1",actorUid:"employee",kind:"in",quantityDelta:-1};
  assert.throws(()=>stock.apply(input),{code:"invalid-quantity"});
});

test("employee adapter rejects sales and manual stock adjustments until invoice workflow is ready",async()=>{
  const fake=fakeSdk({"workspaces/ws/inventory/item/rolls/roll":{quantity:2}});
  const input={db:{},sdk:fake.sdk,workspaceId:"ws",itemId:"item",rollId:"roll",eventId:"op-sale",actorUid:"employee",kind:"sale",quantityDelta:-1};
  assert.throws(()=>stock.apply(input),{code:"invalid-kind"});
});


test("employee cannot record a purchase as an unlinked standalone stock receipt",()=>{
  const fake=fakeSdk({"workspaces/ws/inventory/item/rolls/roll":{quantity:2}});
  const input={db:{},sdk:fake.sdk,workspaceId:"ws",itemId:"item",rollId:"roll",eventId:"purchase-1",actorUid:"employee",kind:"purchase",quantityDelta:4};
  assert.throws(()=>stock.apply(input),{code:"invalid-kind"});
  assert.equal(fake.store.get("workspaces/ws/inventory/item/rolls/roll").quantity,2);
});
