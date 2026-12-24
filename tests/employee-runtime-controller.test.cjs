const assert = require("node:assert/strict");
require("../js/employee-session-gate.js");
require("../js/employee-runtime-controller.js");
const gateApi = globalThis.KSEmployeeSessionGate;
const controllerApi = globalThis.KHEmployeeRuntimeController;

(async function(){
  const gate = gateApi.create();
  const events=[];
  let starts=0,stops=0,authorizedStart=0;
  const controller=controllerApi.create({
    gate,
    resolveStoreId:async user => user.storeId,
    loadMembership:async (storeId,uid) => ({uid,email:uid+"@test.local",role:uid==="owner"?"manager":"employee",active:true}),
    startRuntime:async decision => {starts++;authorizedStart++;assert.equal(decision.allowed,true);},
    stopRuntime:()=>{stops++;},
    onState:s=>events.push(s.state)
  });
  let state=await controller.handleAuthState({uid:"staff",email:"staff@test.local",emailVerified:false,storeId:"owner"});
  assert.equal(state.state,"email-unverified");
  assert.equal(starts,0);

  state=await controller.handleAuthState({uid:"staff",email:"staff@test.local",emailVerified:true,storeId:"owner"});
  assert.equal(state.state,"authorized");
  assert.equal(state.role,"employee");
  assert.equal(starts,1);

  state=await controller.handleAuthState(null);
  assert.equal(state.state,"signed-out");
  assert.ok(stops>=1);

  state=await controller.handleAuthState({uid:"staff",email:"wrong@test.local",emailVerified:true,storeId:"owner"});
  assert.equal(state.state,"denied");
  assert.equal(starts,1,"denied membership never starts app");

  let release;
  const slow=new Promise(resolve=>{release=resolve;});
  const stale=controllerApi.create({
    gate:gateApi.create(),
    resolveStoreId:async user=>{await slow;return user.storeId;},
    loadMembership:async (storeId,uid)=>({uid,email:uid+"@test.local",role:"employee",active:true}),
    startRuntime:async()=>{throw new Error("stale session must not start");},
    stopRuntime:()=>{}
  });
  const pending=stale.handleAuthState({uid:"late",email:"late@test.local",emailVerified:true,storeId:"owner"});
  await Promise.resolve();
  stale.reset();
  release();
  await pending;
  assert.equal(stale.status().state,"signed-out");
  console.log("employee runtime controller tests: PASS");
})().catch(e=>{console.error(e);process.exitCode=1;});
