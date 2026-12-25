'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createManagerOperationalReadAdapter}=require('../js/manager-operational-read-adapter');
const session={uid:'manager-1',email:'boss@example.com',storeId:'manager-1',role:'manager',emailVerified:true,membershipActive:true};
function harness(options={}) {
 const calls=[];
 const auth={currentUser:options.user||{uid:session.uid,email:session.email,emailVerified:true}};
 const rows={
  'stores/manager-1/sales':[{id:'s1',data:{id:'s1',no:'1',ts:10,cust:'Customer'}}],
  'stores/manager-1/sales/s1/lines':[{id:'line-000000',data:{name:'Fabric',q:2,p:8}}],
  'stores/manager-1/sales/s1/priceEdits':[{id:'edit-000000',data:{lineIndex:0,oldPrice:7,newPrice:8,at:11}}],
  'stores/manager-1/inventory':[{id:'m1',data:{id:'m1',name:'Fabric',open:8}}],
  'stores/manager-1/inventory/m1/rolls':[{id:'r1',data:{id:'r1',name:'Roll',open:8}}],
  'stores/manager-1/movements':[{id:'mv1',data:{id:'mv1',mid:'m1',t:'out',q:2}}]
 };
 const sdk={
  doc:(db,...parts)=>({path:parts.join('/')}),
  collection:(db,...parts)=>({path:parts.join('/')}),
  getDoc:async ref=>{calls.push(['getDoc',ref.path]);return options.noMembership?{exists:()=>false}:{exists:()=>true,data:()=>options.member||{uid:session.uid,email:session.email,role:'manager',active:true}};},
  getDocs:async ref=>{calls.push(['getDocs',ref.path]);return{forEach:fn=>(rows[ref.path]||[]).forEach(row=>fn({id:row.id,data:()=>row.data}))};}
 };
 return {calls,adapter:createManagerOperationalReadAdapter({db:{},auth,sdk,session:options.session||session})};
}
test('reads operational headers and all nested documents for a verified manager',async()=>{
 const {adapter,calls}=harness();
 const docs=await adapter.listOperationalDocuments();
 assert.equal(docs.length,6);
 assert.ok(docs.some(x=>x.path.endsWith('/sales/s1/lines/line-000000')));
 assert.ok(docs.some(x=>x.path.endsWith('/sales/s1/priceEdits/edit-000000')));
 assert.ok(docs.some(x=>x.path.endsWith('/inventory/m1/rolls/r1')));
 assert.ok(docs.some(x=>x.path.endsWith('/movements/mv1')));
 assert.ok(calls.some(x=>x[1]==='stores/manager-1/members/manager-1'));
});
test('refuses inactive membership and mismatched auth before source reads',async()=>{
 const inactive=harness({noMembership:true});
 await assert.rejects(inactive.adapter.listOperationalDocuments(),/MEMBERSHIP_NOT_FOUND/);
 assert.equal(inactive.calls.some(x=>x[0]==='getDocs'),false);
 const mismatch=harness({user:{uid:'other',email:session.email,emailVerified:true}});
 await assert.rejects(mismatch.adapter.listOperationalDocuments(),/AUTH_SESSION_MISMATCH/);
});
test('supports the UID-scoped legacy manager without an explicit membership document',async()=>{
 const legacySession={...session,legacyManager:true};
 const {adapter,calls}=harness({noMembership:true,session:legacySession});
 const docs=await adapter.listOperationalDocuments();
 assert.equal(docs.length,6);
 assert.equal(calls.some(x=>x[0]==='getDoc'),false);
});
test('rejects private finance fields in operational source documents',async()=>{
 const {adapter}=harness();
 const original=adapter.listOperationalDocuments;
 // A dedicated adapter whose source returns a forbidden cost field.
 const badSdk={
  doc:(db,...parts)=>({path:parts.join('/')}),
  collection:(db,...parts)=>({path:parts.join('/')}),
  getDoc:async()=>({exists:()=>true,data:()=>({uid:session.uid,email:session.email,role:'manager',active:true})}),
  getDocs:async ref=>({forEach:fn=>{
   if(ref.path==='stores/manager-1/sales')fn({id:'s1',data:()=>({id:'s1',no:'1',ts:1,buy:99})});
  }})
 };
 const bad=createManagerOperationalReadAdapter({db:{},auth:{currentUser:{uid:session.uid,email:session.email,emailVerified:true}},sdk:badSdk,session});
 await assert.rejects(bad.listOperationalDocuments(),/MANAGER_OPERATIONAL_SCHEMA_INVALID/);
});
test('rejects employee sessions and invalid manager scope',()=>{
 assert.throws(()=>createManagerOperationalReadAdapter({db:{},auth:{},sdk:{},session:{...session,role:'employee'}}),/MANAGER_OPERATIONAL_SESSION_REQUIRED/);
 assert.throws(()=>createManagerOperationalReadAdapter({db:{},auth:{},sdk:{},session:{...session,storeId:'other'}}),/MANAGER_OPERATIONAL_SESSION_REQUIRED/);
});
console.log('manager operational read adapter tests passed');
