'use strict';
const assert=require('node:assert/strict');
const {createEmployeeBrowserRuntime}=require('../js/employee-browser-runtime');

async function scenario(role) {
  const calls=[];
  const user={uid:'u1',emailVerified:true};
  const firebase={auth:{currentUser:user},db:{},authSdk:{},firestoreSdk:{}};
  const session={uid:'u1',email:'a@example.com',storeId:'store1',role,emailVerified:true,membershipActive:true};
  let authEvents;
  const runtime=createEmployeeBrowserRuntime({
    initializeFirebase:async()=>{calls.push('firebase');return firebase;},
    createAuthController:({onState,onAuthorized})=>({
      start(){authEvents={onState,onAuthorized};},
      stop(){calls.push('auth-stop');}
    }),
    createScriptLoader:opts=>({failed:()=>false,loaded:()=>['scripts'],start:async s=>{
      calls.push('scripts');
      const normalized=Object.freeze({...s,email:s.email.trim().toLowerCase()});
      await opts.prepareStorage(normalized);
      await opts.startStoreSync(normalized);
    }}),
    createStoreRuntime:opts=>{
      assert.deepEqual(opts.session,session);
      assert.equal(opts.db,firebase.db);
      return {
        publishManagerSnapshot:async()=>calls.push('manager-publish'),
        refreshEmployeeSnapshot:async()=>calls.push('employee-refresh')
      };
    },
    getKapp:()=>({snap(){},applyRemote(){}}),
    prepareStorage:async()=>({getItem(){},setItem(){},removeItem(){}}),
    loadScript:async()=>{},
    onState:s=>calls.push('state:'+s.status)
  });
  await runtime.start();
  await authEvents.onAuthorized(session);
  assert.ok(calls.includes('scripts'));
  assert.ok(calls.includes(role==='manager'?'manager-publish':'employee-refresh'));
  assert.equal(runtime.status().uid,'u1');
  await runtime.stop();
  assert.equal(runtime.status().started,false);
}
(async()=>{
  await scenario('manager');
  await scenario('employee');
  let authorized;
  const user={uid:'u1',emailVerified:true};
  const session={uid:'u1',email:'a@example.com',storeId:'store1',role:'employee',emailVerified:true,membershipActive:true};
  const f={auth:{currentUser:user},db:{},authSdk:{},firestoreSdk:{}};
  const r=createEmployeeBrowserRuntime({
    initializeFirebase:async()=>f,
    createAuthController:o=>({start(){authorized=o.onAuthorized;},stop(){}}),
    createScriptLoader:o=>({failed:()=>false,loaded:()=>['scripts'],start:async s=>{const normalized=Object.freeze({...s,email:s.email.trim().toLowerCase()});await o.prepareStorage(normalized);await o.startStoreSync(normalized);}}),
    createStoreRuntime:()=>({refreshEmployeeSnapshot:async()=>{}}),
    getKapp:()=>({snap(){},applyRemote(){}}),
    prepareStorage:async()=>({getItem(){},setItem(){},removeItem(){}}),
    loadScript:async()=>{},onState:()=>{}
  });
  await r.start();
  await authorized(session);
  f.auth.currentUser={uid:'different',emailVerified:true};
  assert.equal(r.status().runtimeLoaded,false);
  await r.stop();
  let staleAuth;
  let syncStarted=false;
  const staleSession={uid:'u-stale',email:'stale@example.com',storeId:'store1',role:'employee',emailVerified:true,membershipActive:true};
  const staleFirebase={auth:{currentUser:{uid:'u-stale',emailVerified:true}},db:{},authSdk:{},firestoreSdk:{}};
  const staleRuntime=createEmployeeBrowserRuntime({
    initializeFirebase:async()=>staleFirebase,
    createAuthController:o=>({start(){staleAuth=o.onAuthorized;},stop(){}}),
    createScriptLoader:o=>({failed:()=>false,loaded:()=>[],start:async s=>{
      const normalized=Object.freeze({...s});
      await o.prepareStorage(normalized);
      staleFirebase.auth.currentUser={uid:'someone-else',emailVerified:true};
      await o.startStoreSync(normalized);
    }}),
    createStoreRuntime:()=>{syncStarted=true;return {refreshEmployeeSnapshot:async()=>{}};},
    getKapp:()=>({snap(){},applyRemote(){}}),
    prepareStorage:async()=>({getItem(){},setItem(){},removeItem(){}}),
    loadScript:async()=>{},onState:()=>{}
  });
  await staleRuntime.start();
  await assert.rejects(staleAuth(staleSession),/AUTH_SESSION_STALE/);
  assert.equal(syncStarted,false);
  await staleRuntime.stop();
  console.log('employee browser runtime composition tests passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
