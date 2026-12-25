'use strict';

/* Applies operational Firestore readback to the manager's existing KAPP state.
   The manager snapshot remains the authority for private finance fields. */
const { mergeEmployeeOperationalDocuments } = require('./employee-operational-merge');

function createManagerOperationalRuntimeAdapter(options) {
  options=options||{};
  const {session,reader,kapp,isSessionCurrent}=options;
  if(!session||session.role!=='manager'||typeof session.uid!=='string'||!session.uid||
     session.storeId!==session.uid||session.emailVerified!==true||session.membershipActive!==true) {
    throw new Error('MANAGER_OPERATIONAL_RUNTIME_SESSION_REQUIRED');
  }
  if(!reader||typeof reader.listOperationalDocuments!=='function'||!kapp||
     typeof kapp.snap!=='function'||typeof kapp.applyRemote!=='function'||
     typeof isSessionCurrent!=='function') {
    throw new TypeError('manager reader, KAPP bridge and session guard are required');
  }
  function assertCurrent(){
    if(!isSessionCurrent(session)){
      const error=new Error('AUTH_SESSION_STALE');
      error.code='AUTH_SESSION_STALE';
      throw error;
    }
  }
  async function refreshManagerOperationalState(){
    assertCurrent();
    const base=kapp.snap();
    assertCurrent();
    const documents=await reader.listOperationalDocuments();
    assertCurrent();
    const merged=mergeEmployeeOperationalDocuments(base,documents);
    assertCurrent();
    await kapp.applyRemote(merged);
    assertCurrent();
    return Object.freeze({applied:true,storeId:session.storeId,documentsRead:documents.length});
  }
  return Object.freeze({refreshManagerOperationalState});
}
module.exports={createManagerOperationalRuntimeAdapter};
