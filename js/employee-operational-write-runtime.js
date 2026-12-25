'use strict';

const { createEmployeeOperationalDelta } = require('./employee-operational-delta');
const { createEmployeeStoreWritePlan } = require('./employee-store-write-plan');

/* Stateful, injected write coordinator. The caller supplies the latest
   sanitized employee projection; the Firestore adapter rechecks membership. */
function createEmployeeOperationalWriteRuntime(options) {
  options=options||{};
  const {session,firestoreAdapter,isSessionCurrent}=options;
  if(!session||session.role!=='employee'||session.emailVerified!==true||
     session.membershipActive!==true||typeof session.uid!=='string'||!session.uid||
     typeof session.storeId!=='string'||!session.storeId) {
    throw new Error('EMPLOYEE_OPERATIONAL_WRITE_SESSION_REQUIRED');
  }
  if(!firestoreAdapter||typeof firestoreAdapter.commitWritePlan!=='function'||
     typeof isSessionCurrent!=='function') {
    throw new TypeError('employee Firestore adapter and session guard are required');
  }
  let baseline=null;
  function assertCurrent(){
    if(!isSessionCurrent(session)){
      const error=new Error('AUTH_SESSION_STALE');error.code='AUTH_SESSION_STALE';throw error;
    }
  }
  function normalizeProjection(value){
    if(!value||value.mode!=='employee-store-document-projection'||
       value.storeId!==session.storeId||value.readOnly!==true||
       value.writesPerformed!==0||!Array.isArray(value.documents)){
      throw new Error('EMPLOYEE_WRITE_PROJECTION_INVALID');
    }
    return value.documents;
  }
  function setBaseline(projection){
    assertCurrent();
    baseline=normalizeProjection(projection).map(x=>({path:x.path,data:x.data}));
    return Object.freeze({baselineDocuments:baseline.length});
  }
  async function commitProjection(projection){
    assertCurrent();
    if(!baseline)throw new Error('EMPLOYEE_WRITE_BASELINE_REQUIRED');
    const next=normalizeProjection(projection);
    const delta=createEmployeeOperationalDelta(baseline,next,session.storeId);
    if(delta.writes.length===0)return Object.freeze({committed:true,writeCount:0,unchanged:true});
    const plan=createEmployeeStoreWritePlan(session,{
      mode:'employee-store-document-projection',storeId:session.storeId,
      readOnly:true,writesPerformed:0,
      documents:delta.writes.map(item=>({path:item.path,data:item.data}))
    });
    if(plan.writes.length!==delta.writes.length)throw new Error('EMPLOYEE_WRITE_PLAN_INCOMPLETE');
    assertCurrent();
    const result=await firestoreAdapter.commitWritePlan(plan);
    if (!result || result.committed !== true) throw new Error('EMPLOYEE_WRITE_COMMIT_UNCONFIRMED');
    // The remote batch is already durable; advance the local baseline before
    // checking session freshness again so a post-commit sign-out cannot cause
    // an append-only price edit to be replayed on the next session.
    baseline=next.map(x=>({path:x.path,data:x.data}));
    assertCurrent();
    return Object.freeze({...result,deltaCount:delta.writes.length});
  }
  return Object.freeze({setBaseline,commitProjection,baselineCount:()=>baseline?baseline.length:0});
}
module.exports={createEmployeeOperationalWriteRuntime};
