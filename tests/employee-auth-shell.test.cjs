'use strict';
const assert=require('node:assert/strict');
const {createEmployeeAuthShell}=require('../js/employee-auth-shell');
(async()=>{
 const calls=[],renders=[]; let invitation=true;
 const runtime={
  start:async()=>{renders.push({state:'waiting-auth'});},
  signIn:async(e,p)=>calls.push(['signIn',e,p]),
  createEmployeeAccount:async(e,p)=>calls.push(['create',e,p]),
  createManagerAccount:async(e,p)=>calls.push(['createManager',e,p]),
  resetPassword:async(e)=>calls.push(['resetPassword',e]),
  resendVerification:async()=>calls.push(['resend']),
  refreshVerification:async()=>calls.push(['refresh']),
  signOut:async()=>calls.push(['signOut'])
 };
 const view={
  render:x=>renders.push(x),readCredentials:()=>({email:'staff@example.com',password:'secret1'}),
  setBusy:x=>calls.push(['busy',x]),setMode:x=>calls.push(['mode',x]),hasInvitation:()=>invitation
 };
 const shell=createEmployeeAuthShell({runtime,view});
 await shell.start();
 shell.handleState({state:'email-unverified',uid:'staff-uid'});
 assert.ok(renders.some(x=>x.status==='email-unverified' && x.canResend && x.canSignOut));
 shell.handleState({status:'runtime-loading',uid:'staff-uid',session:{role:'employee'}});
 assert.ok(renders.some(x=>x.status==='runtime-loading' && x.role==='employee'));
 await shell.submit();
 shell.handleState({state:'error',error:'permission-denied'});
 assert.ok(renders.some(x=>x.status==='error' && x.message.includes('قواعد قاعدة البيانات')));
 shell.handleState({state:'error',error:'auth/invalid-api-key'});
 assert.ok(renders.some(x=>x.status==='error' && x.message.includes('auth/invalid-api-key')));
 shell.setMode('create');
 await shell.submit();
 invitation=false; shell.setMode('manager-create');
 await shell.submit();
 await shell.resend(); await shell.refresh(); await shell.signOut();
 await shell.resetPassword();
 assert.deepEqual(calls.filter(x=>['signIn','create','createManager','resend','refresh','signOut','resetPassword'].includes(x[0])),[
  ['signIn','staff@example.com','secret1'],['create','staff@example.com','secret1'],
  ['createManager','staff@example.com','secret1'],['resend'],['refresh'],['signOut'],['resetPassword','staff@example.com']
 ]);
 assert.ok(renders.some(x=>x.message==='جارٍ التحقق من حالة الحساب…'));
 assert.equal(shell.status().mode,'manager-create');
 assert.equal(typeof shell.handleState,'function');
 assert.throws(()=>createEmployeeAuthShell({runtime:{},view:{}}),/runtime.start is required/);
 console.log('employee auth shell tests passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
