'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createManagerOperationalRuntimeAdapter}=require('../js/manager-operational-runtime-adapter');
const session={uid:'manager-1',storeId:'manager-1',role:'manager',emailVerified:true,membershipActive:true};
function setup(options={}){
 let applied=null,reads=0,current=true;
 const base={sal:[{id:'s1',paid:25,lines:[{mid:'m1',rid:'r1',p:8,c:3}]}],
  stk:[{id:'m1',buy:4,rolls:[{id:'r1',buy:4,open:10}]}],mov:[]};
 const reader={listOperationalDocuments:async()=>{reads++;return options.documents||[
  {path:'stores/manager-1/sales/s1',data:{id:'s1',no:'1'}},
  {path:'stores/manager-1/sales/s1/lines/line-000000',data:{mid:'m1',rid:'r1',p:12}},
  {path:'stores/manager-1/sales/s1/priceEdits/edit-000000',data:{lineIndex:0,oldPrice:8,newPrice:12,at:10}},
  {path:'stores/manager-1/inventory/m1',data:{id:'m1',open:8}},
  {path:'stores/manager-1/inventory/m1/rolls/r1',data:{id:'r1',open:8,warehouse:'2'}},
  {path:'stores/manager-1/movements/mv1',data:{id:'mv1',mid:'m1',rid:'r1',t:'out',q:2}}
 ];}};
 const kapp={snap:()=>base,applyRemote:async value=>{applied=value;}};
 const adapter=createManagerOperationalRuntimeAdapter({session,reader,kapp,isSessionCurrent:()=>current});
 return {adapter,base,get applied(){return applied;},get reads(){return reads;},set current(v){current=v;}};
}
test('reads operational docs and applies merged state without losing private finance',async()=>{
 const x=setup();
 const result=await x.adapter.refreshManagerOperationalState();
 assert.equal(result.applied,true);
 assert.equal(result.documentsRead,6);
 assert.equal(x.applied.sal[0].lines[0].p,12);
 assert.equal(x.applied.sal[0].lines[0].c,3);
 assert.equal(x.applied.sal[0].paid,25);
 assert.equal(x.applied.stk[0].buy,4);
 assert.equal(x.applied.stk[0].rolls[0].buy,4);
 assert.equal(x.applied.stk[0].rolls[0].warehouse,'2');
 assert.equal(x.applied.mov[0].id,'mv1');
});
test('does not apply when the session becomes stale during readback',async()=>{
 const x=setup({documents:[]});
 const original=x.adapter;
 let applied=false;
 const adapter=createManagerOperationalRuntimeAdapter({session,reader:{listOperationalDocuments:async()=>{x.current=false;return[];}},kapp:{snap:()=>({sal:[],stk:[],mov:[]}),applyRemote:()=>{applied=true;}},isSessionCurrent:()=>x.current});
 await assert.rejects(adapter.refreshManagerOperationalState(),/AUTH_SESSION_STALE/);
 assert.equal(applied,false);
});
test('rejects employee sessions',()=>{
 assert.throws(()=>createManagerOperationalRuntimeAdapter({session:{...session,role:'employee'},reader:{},kapp:{},isSessionCurrent:()=>true}),/MANAGER_OPERATIONAL_RUNTIME_SESSION_REQUIRED/);
});
