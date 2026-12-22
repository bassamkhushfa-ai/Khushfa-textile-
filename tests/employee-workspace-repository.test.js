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
  assert.deepEqual(Object.keys(latest[0]).sort(),["groupId","id","name","rolls","sku"]);
  assert.deepEqual(Object.keys(latest[0].rolls[0]).sort(),["id","name","quantity","updatedAt","updatedBy","warehouse"]);
  assert.equal("buy" in latest[0],false);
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
