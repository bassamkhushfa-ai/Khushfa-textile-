'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createEmployeeOperationalWriteRuntime}=require('../js/employee-operational-write-runtime');
const session={uid:'employee-1',storeId:'manager-1',role:'employee',emailVerified:true,membershipActive:true};
const projection=(docs)=>({mode:'employee-store-document-projection',storeId:session.storeId,readOnly:true,writesPerformed:0,documents:docs});
const base=()=>[
 {path:'stores/manager-1/sales/s1',data:{id:'s1',no:'1',ts:1}},
 {path:'stores/manager-1/sales/s1/lines/line-000000',data:{name:'Fabric',q:2,p:8}}
];
test('computes and commits only changed operational documents, then advances baseline',async()=>{
 let received=null;
 const runtime=createEmployeeOperationalWriteRuntime({session,isSessionCurrent:()=>true,
  firestoreAdapter:{commitWritePlan:async plan=>{received=plan;return{committed:true,writeCount:plan.writes.length};}}});
 runtime.setBaseline(projection(base()));
 const next=base();next[1]={path:next[1].path,data:{name:'Fabric',q:2,p:10}};
 next.push({path:'stores/manager-1/sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:8,newPrice:10,at:2}});
 const result=await runtime.commitProjection(projection(next));
 assert.equal(result.committed,true);assert.equal(result.deltaCount,2);
 assert.equal(received.writes.length,2);assert.equal(received.writes[0].data.p,10);
 assert.equal(runtime.baselineCount(),3);
 const unchanged=await runtime.commitProjection(projection(next));
 assert.equal(unchanged.unchanged,true);assert.equal(unchanged.writeCount,0);
});
test('does not advance baseline if Firestore rejects the commit',async()=>{
 const runtime=createEmployeeOperationalWriteRuntime({session,isSessionCurrent:()=>true,
  firestoreAdapter:{commitWritePlan:async()=>{throw new Error('RULES_DENIED');}}});
 runtime.setBaseline(projection(base()));
 const next=base();next[1]={path:next[1].path,data:{name:'Fabric',q:2,p:11}};
 next.push({path:'stores/manager-1/sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:8,newPrice:11,at:2}});
 await assert.rejects(runtime.commitProjection(projection(next)),/RULES_DENIED/);
 assert.equal(runtime.baselineCount(),2);
});
test('rejects stale sessions and refuses to write before a baseline is established',async()=>{
 let current=false,commits=0;
 const runtime=createEmployeeOperationalWriteRuntime({session,isSessionCurrent:()=>current,
  firestoreAdapter:{commitWritePlan:async()=>{commits++;}}});
 assert.throws(()=>runtime.setBaseline(projection(base())),/AUTH_SESSION_STALE/);
 current=true;
 await assert.rejects(runtime.commitProjection(projection(base())),/EMPLOYEE_WRITE_BASELINE_REQUIRED/);
 assert.equal(commits,0);
});
test('rejects deletions until an audited void flow exists',async()=>{
 const runtime=createEmployeeOperationalWriteRuntime({session,isSessionCurrent:()=>true,
  firestoreAdapter:{commitWritePlan:async()=>({committed:true})}});
 runtime.setBaseline(projection(base()));
 await assert.rejects(runtime.commitProjection(projection([base()[0]])),/EMPLOYEE_DELETE_REQUIRES_AUDITED_VOID/);
});

test('advances baseline after a durable commit even if the session expires immediately afterward',async()=>{
 let current=true;
 const runtime=createEmployeeOperationalWriteRuntime({session,isSessionCurrent:()=>current,
  firestoreAdapter:{commitWritePlan:async()=>{current=false;return{committed:true,writeCount:1};}}});
 runtime.setBaseline(projection(base()));
 const next=base();next[1]={path:next[1].path,data:{name:'Fabric',q:2,p:13}};
 next.push({path:'stores/manager-1/sales/s1/priceEdits/e1',data:{lineIndex:0,oldPrice:8,newPrice:13,at:2}});
 await assert.rejects(runtime.commitProjection(projection(next)),/AUTH_SESSION_STALE/);
 assert.equal(runtime.baselineCount(),3);
});
