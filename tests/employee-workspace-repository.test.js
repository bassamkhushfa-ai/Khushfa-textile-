"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const repository=require("../js/employee-workspace-repository.js");

test("repository exposes only allowlisted item and roll fields",()=>{
  const listeners=[];
  const sdk={
    collection:function(){return Array.prototype.slice.call(arguments,1).join("/");},
    doc:function(){return Array.prototype.slice.call(arguments,1).join("/");},
    onSnapshot:function(ref,next){
      listeners.push({ref:ref,next:next});
      return function(){};
    }
  };
  const repo=repository.create({db:{},sdk:sdk,workspaceId:"workspace-1",uid:"employee-1"});
  let latest;
  repo.watchInventory(function(items){latest=items;});
  listeners[0].next({forEach:function(fn){
    fn({id:"fabric-1",data:function(){return {
      name:"Curtain fabric",groupId:"curtains",sku:"A-1",
      wholesalePrice:24,retailPrice:30,
      buy:19.5,cost:12,profit:7,creditBalance:900
    };}});
  }});
  const rollListener=listeners.find(x=>x.ref.endsWith("/rolls"));
  assert.ok(rollListener);
  rollListener.next({forEach:function(fn){
    fn({id:"roll-1",data:function(){return {
      name:"Roll 1",warehouse:"2",quantity:25,
      updatedBy:"employee-1",buy:19.5,cost:12
    };}});
  }});
  assert.equal(latest.length,1);
  assert.deepEqual(Object.keys(latest[0]).sort(),["groupId","id","name","retailPrice","rolls","sku","wholesalePrice"]);
  assert.deepEqual(Object.keys(latest[0].rolls[0]).sort(),["id","name","quantity","updatedAt","updatedBy","warehouse"]);
  assert.equal(latest[0].wholesalePrice,"24");
  assert.equal(latest[0].retailPrice,"30");
  assert.equal("buy" in latest[0],false);
  assert.equal("cost" in latest[0],false);
  assert.equal("profit" in latest[0],false);
  assert.equal("cost" in latest[0].rolls[0],false);
  repo.dispose();
});

test("repository rejects missing workspace identity",()=>{
  assert.throws(()=>repository.create({db:{},sdk:{},uid:"employee"}),{code:"invalid-workspace-id"});
});

test("repository does not allow use after dispose",()=>{
  const sdk={collection:function(){return "x";},doc:function(){return "x";},onSnapshot:function(){return function(){};}};
  const repo=repository.create({db:{},sdk:sdk,workspaceId:"ws",uid:"employee"});
  repo.dispose();
  assert.throws(()=>repo.watchInventory(function(){}),{code:"disposed"});
});

test("repository delegates stock and sale commands with fixed workspace and actor identity",async()=>{
  const calls=[];
  const stockOperation={apply:async function(input){calls.push({type:"stock",input:input});return {status:"applied"};}};
  const saleOperation={apply:async function(input){calls.push({type:"sale",input:input});return {status:"applied"};}};
  const sdk={collection:function(){return "x";},doc:function(){return "x";},onSnapshot:function(){return function(){};}};
  const repo=repository.create({
    db:{database:true},sdk:sdk,workspaceId:"ws-7",uid:"employee-7",
    stockOperation:stockOperation,saleOperation:saleOperation
  });
  await repo.receiveStock({itemId:"item",rollId:"roll",eventId:"event",kind:"in",quantityDelta:2,actorUid:"forged"});
  await repo.createSale({saleId:"sale",operationId:"operation",sale:{saleNo:"1",date:"2026-12-22",kind:"rt",lines:[]}});
  assert.equal(calls[0].input.workspaceId,"ws-7");
  assert.equal(calls[0].input.actorUid,"employee-7");
  assert.equal(calls[1].input.workspaceId,"ws-7");
  assert.equal(calls[1].input.actorUid,"employee-7");
  repo.dispose();
});

test("inventory metadata refresh preserves the existing roll subscription data",()=>{
  const listeners=[];
  const sdk={
    collection:function(){return Array.prototype.slice.call(arguments,1).join("/");},
    doc:function(){return Array.prototype.slice.call(arguments,1).join("/");},
    onSnapshot:function(ref,next){
      const entry={ref:ref,next:next,stopped:false};
      listeners.push(entry);
      return function(){entry.stopped=true;};
    }
  };
  const repo=repository.create({db:{},sdk:sdk,workspaceId:"ws",uid:"employee"});
  let latest;
  repo.watchInventory(function(items){latest=items;});
  const inventory=listeners[0];
  const sendItem=function(name){
    inventory.next({forEach:function(fn){
      fn({id:"item-1",data:function(){return {name:name,groupId:"curtains",sku:"A1"};}});
    }});
  };
  sendItem("Curtain fabric");
  const rolls=listeners.find(x=>x.ref.endsWith("/rolls"));
  rolls.next({forEach:function(fn){
    fn({id:"roll-1",data:function(){return {name:"Roll 1",warehouse:"1",quantity:12};}});
  }});
  sendItem("Updated curtain fabric");
  assert.equal(latest[0].name,"Updated curtain fabric");
  assert.equal(latest[0].rolls.length,1);
  assert.equal(latest[0].rolls[0].quantity,12);
  assert.equal(rolls.stopped,false);
  repo.dispose();
});
