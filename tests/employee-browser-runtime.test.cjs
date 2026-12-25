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
      stop(){calls.push('auth-stop');},
      signIn:(email,password)=>{calls.push('sign-in:'+email+':'+password);return 'signed-in';},
      createEmployeeAccount:(email,password)=>{calls.push('create:'+email+':'+password);return 'created';},
      resendVerification:()=>{calls.push('resend');return 'resent';},
      refreshVerification:()=>{calls.push('refresh');return 'refreshed';},
      signOut:()=>{calls.push('sign-out');return 'signed-out';}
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
        refreshEmployeeSnapshot:async()=>calls.push('employee-refresh'),
        commitEmployeeSnapshot:async()=>{calls.push('employee-save');return {committed:true};},
        refreshManagerOperationalState:async()=>calls.push('manager-operational-refresh')
      };
    },
    getKapp:()=>({snap(){},applyRemote(){}}),
    installEmployeeSaveHook:({session:hookSession,commit})=>{
      assert.deepEqual(hookSession,session);assert.equal(typeof commit,'function');
      calls.push('employee-save-hook');return{stop:()=>calls.push('employee-save-hook-stop')};
    },
    prepareStorage:async()=>({getItem(){},setItem(){},removeItem(){}}),
    loadScript:async()=>{},
    onState:s=>calls.push('state:'+s.status)
  });
  await runtime.start();
  assert.equal(await runtime.signIn('manager@example.com','secret'),'signed-in');
  assert.equal(await runtime.createEmployeeAccount('staff@example.com','secret2'),'created');
  assert.equal(await runtime.resendVerification(),'resent');
  assert.equal(await runtime.refreshVerification(),'refreshed');
  assert.equal(await runtime.signOut(),'signed-out');
  assert.ok(calls.includes('sign-in:manager@example.com:secret'));
  assert.ok(calls.includes('create:staff@example.com:secret2'));
  assert.ok(calls.includes('resend') && calls.includes('refresh') && calls.includes('sign-out'));
  await authEvents.onAuthorized(session);
  assert.ok(calls.includes('scripts'));
  assert.ok(calls.includes(role==='manager'?'manager-publish':'employee-refresh'));
  if(role==='manager') {
    assert.ok(calls.includes('manager-operational-refresh'));
    assert.ok(calls.indexOf('manager-operational-refresh') < calls.indexOf('manager-publish'));
    await assert.rejects(runtime.commitEmployeeSnapshot(),/EMPLOYEE_WRITE_RUNTIME_NOT_AVAILABLE/);
  } else {
    assert.ok(calls.includes('employee-save-hook'));
    assert.deepEqual(await runtime.commitEmployeeSnapshot(),{committed:true});
    assert.ok(calls.includes('employee-save'));
  }
  assert.equal(runtime.status().uid,'u1');
  await runtime.stop();
  if(role==='employee') assert.ok(calls.includes('employee-save-hook-stop'));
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
    createStoreRuntime:()=>({refreshEmployeeSnapshot:async()=>{},publishManagerSnapshot:async()=>{},refreshManagerOperationalState:async()=>{}}),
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

  // Manager startup must fail closed if operational readback is not wired.
  const managerSession={uid:'manager-1',email:'m@example.com',storeId:'manager-1',role:'manager',emailVerified:true,membershipActive:true};
  let managerAuthorize;
  const managerFirebase={auth:{currentUser:{uid:'manager-1',emailVerified:true}},db:{},authSdk:{},firestoreSdk:{}};
  const incompleteManager=createEmployeeBrowserRuntime({
    initializeFirebase:async()=>managerFirebase,
    createAuthController:o=>({start(){managerAuthorize=o.onAuthorized;},stop(){}}),
    createScriptLoader:o=>({failed:()=>false,loaded:()=>['scripts'],start:async s=>{await o.prepareStorage(s);await o.startStoreSync(s);}}),
    createStoreRuntime:()=>({publishManagerSnapshot:async()=>{}}),
    getKapp:()=>({snap(){},applyRemote(){}}),
    prepareStorage:async()=>({getItem(){},setItem(){},removeItem(){}}),
    loadScript:async()=>{},onState:()=>{}
  });
  await incompleteManager.start();
  await assert.rejects(managerAuthorize(managerSession),/MANAGER_OPERATIONAL_READBACK_NOT_AVAILABLE/);
  await incompleteManager.stop();


  let pendingAuthorized, flushCalled=false, authSignOutCalled=false;
  const pendingSession={uid:'pending-1',email:'p@example.com',storeId:'store1',role:'employee',emailVerified:true,membershipActive:true};
  const pendingFirebase={auth:{currentUser:{uid:'pending-1',emailVerified:true}},db:{},authSdk:{},firestoreSdk:{}};
  const pendingRuntime=createEmployeeBrowserRuntime({
    initializeFirebase:async()=>pendingFirebase,
    createAuthController:o=>({start(){pendingAuthorized=o.onAuthorized;},stop(){},signOut:async()=>{authSignOutCalled=true;return 'signed-out';}}),
    createScriptLoader:o=>({failed:()=>false,loaded:()=>['scripts'],start:async s=>{await o.prepareStorage(s);await o.startStoreSync(s);}}),
    createStoreRuntime:()=>({refreshEmployeeSnapshot:async()=>{},commitEmployeeSnapshot:async()=>({committed:true})}),
    getKapp:()=>({snap(){},applyRemote(){}}),
    installEmployeeSaveHook:()=>({flush:async()=>{flushCalled=true;return{committed:false,error:new Error('SAVE_PENDING')};},stop(){}}),
    prepareStorage:async()=>({getItem(){},setItem(){},removeItem(){}}),
    loadScript:async()=>{},onState:()=>{}
  });
  await pendingRuntime.start();
  await pendingAuthorized(pendingSession);
  await assert.rejects(pendingRuntime.signOut(),/SAVE_PENDING/);
  assert.equal(flushCalled,true);
  assert.equal(authSignOutCalled,false);
  await pendingRuntime.stop();
  assert.equal(typeof createEmployeeBrowserRuntime,'function');
  console.log('employee browser runtime composition tests passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
