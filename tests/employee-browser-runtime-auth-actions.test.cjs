'use strict';
const assert=require('node:assert/strict');
const {createEmployeeBrowserRuntime}=require('../js/employee-browser-runtime');
(async()=>{
  const calls=[];
  const authController={
    start(){},
    stop(){},
    signIn:(email,password)=>{calls.push(['signIn',email,password]);return 'signed-in';},
    createEmployeeAccount:(email,password)=>{calls.push(['createEmployeeAccount',email,password]);return 'created';},
    resendVerification:()=>{calls.push(['resendVerification']);return 'resent';},
    refreshVerification:()=>{calls.push(['refreshVerification']);return 'refreshed';},
    signOut:()=>{calls.push(['signOut']);return 'signed-out';}
  };
  const runtime=createEmployeeBrowserRuntime({
    initializeFirebase:async()=>({auth:{currentUser:null},db:{},authSdk:{},firestoreSdk:{}}),
    createAuthController:()=>authController,
    createScriptLoader:()=>({start:async()=>{},loaded:()=>[],failed:()=>false}),
    createStoreRuntime:()=>({}),
    getKapp:()=>({}),
    prepareStorage:async()=>({getItem(){},setItem(){},removeItem(){}}),
    loadScript:async()=>{},
    onState:()=>{}
  });
  await runtime.start();
  assert.equal(await runtime.signIn('manager@example.com','secret'),'signed-in');
  assert.equal(await runtime.createEmployeeAccount('staff@example.com','secret'),'created');
  assert.equal(await runtime.resendVerification(),'resent');
  assert.equal(await runtime.refreshVerification(),'refreshed');
  assert.equal(await runtime.signOut(),'signed-out');
  assert.deepEqual(calls,[
    ['signIn','manager@example.com','secret'],
    ['createEmployeeAccount','staff@example.com','secret'],
    ['resendVerification'],
    ['refreshVerification'],
    ['signOut']
  ]);
  await runtime.stop();
  console.log('employee browser runtime auth action tests passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
