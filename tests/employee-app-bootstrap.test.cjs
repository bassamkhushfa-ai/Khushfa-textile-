'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createEmployeeAppBootstrap}=require('../js/employee-app-bootstrap');

function node(){
 const listeners={},classes=new Set();
 return {hidden:false,value:'',textContent:'',children:[],disabled:false,classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);},contains(name){return classes.has(name);}},
  querySelector(){return null;},
  addEventListener(type,fn){listeners[type]=fn;},
  appendChild(child){this.children.push(child);},
  replaceChildren(){this.children=[];},
  setAttribute(){},
  get listeners(){return listeners;}
 };
}
function fixture(role='manager'){
 const auth=node(),app=node(),invite=node(),email=node(),result=node(),list=node(),create=node(),refresh=node(),managerSync=node(),saveStatus=node(),employeeSync=node();
 invite.querySelector=selector=>({
  '[data-invite-email]':email,
  '[data-invite-result]':result,
  '[data-employee-list]':list,
  '[data-invite-create]':create,
  '[data-employee-refresh]':refresh,
  '[data-manager-sync]':managerSync
 }[selector]||null);
 const body=node();
 const document={head:node(),body,getElementById:id=>({
  employeeAuth:auth,khushfaApp:app,employeeManagerTools:invite,employeeSaveStatus:saveStatus,employeeSyncButton:employeeSync
 }[id]||null),createElement:()=>node()};
 const session={uid:'manager-1',email:'manager@example.com',storeId:'manager-1',role,emailVerified:true,membershipActive:true};
 const firebase={db:{},auth:{currentUser:{uid:'manager-1',email:'manager@example.com',emailVerified:true}},
  authSdk:{},firestoreSdk:{}};
 let compositionOptions=null,inviteCalls=[],saveHookOptions=null,storeSyncCalls=[],signOutCalls=0;
 const modules={
  firebaseBridge:{create:()=>({initialize:async()=>firebase})},
  firebaseSdkModuleLoader:{create:()=>({load:async()=>({})})},
  createEmployeeLoginView:()=>({}),
  createEmployeeDeviceUnlock:()=>({supported:()=>false,hasCredential:async()=>false,enroll:async()=>{},unlock:async()=>{}}),
  createEmployeeAuthComposition:options=>{
   compositionOptions=options;
   return {start:async()=>{
     const f=await options.runtimeOptions.initializeFirebase();
     options.runtimeOptions.createStoreRuntime({session,db:f.db,auth:f.auth,sdk:f.firestoreSdk,kapp:{}});
     if(role==='employee')options.runtimeOptions.installEmployeeSaveHook({commit:async()=>({committed:true})});
     options.onState({state:'ready',session});
   },stop:async()=>{},runtime:{signOut:async()=>{signOutCalls++;return 'signed-out';}}};
  },
  createEmployeeFirebaseAuthController:()=>({}),
  createEmployeeKappStoreRuntime:()=>({
   refreshManagerOperationalState:async()=>storeSyncCalls.push('readback'),
   publishManagerSnapshot:async()=>storeSyncCalls.push('publish'),
   refreshEmployeeSnapshot:async()=>storeSyncCalls.push('employee-refresh')
  }),
  createEmployeeKappSaveHook:options=>{saveHookOptions=options;return{flush:async()=>({committed:true}),pending:()=>false,stop(){}};},
  createManagerInvitationAdapter:()=>{
   let employeeActive=true;
   return {
    createInvite:async email=>{inviteCalls.push(email);return{storeId:'manager-1',inviteId:'invite-1',email,expiresAt:123};},
    listEmployees:async()=>[{uid:'staff-1',email:'staff@example.com',active:employeeActive}],
    setEmployeeActive:async(uid,active)=>{employeeActive=active;return{uid,active};}
   };
  }
 };
 let reloads=0;
 const root={document,location:{href:'https://khushfa-textile.web.app/',search:'',reload:()=>{reloads++;}},
  crypto:{randomUUID:()=> 'random-id'},KHRuntimeScriptLoader:{create:()=>({})},
  KHLocalIsolation:{createStorageFacade:()=>({getItem(){},setItem(){},removeItem(){}})},
  localStorage:{},URL,URLSearchParams,Uint8Array};
 const bootstrap=createEmployeeAppBootstrap({root,document,modules,firebaseConfig:{projectId:'khushfa-textile'}});
 return {bootstrap,auth,app,invite,email,result,list,create,refresh,managerSync,employeeSync,saveStatus,body,modules,root,get reloads(){return reloads;},get compositionOptions(){return compositionOptions;},get saveHookOptions(){return saveHookOptions;},inviteCalls,storeSyncCalls,get signOutCalls(){return signOutCalls;}};
}

test('auth-first bootstrap keeps the accounting app hidden until a verified ready state',async()=>{
 const f=fixture();
 assert.equal(f.app.hidden,false);
 await f.bootstrap.start();
 assert.equal(f.app.hidden,false);
 assert.equal(f.auth.hidden,true);
 assert.equal(f.invite.hidden,false);
 assert.equal(f.employeeSync.hidden,true);
 assert.equal(f.bootstrap.status().role,'manager');
 assert.equal(f.body.classList.contains('kh-employee-role'),false);
 f.compositionOptions.runtimeOptions.installEmployeeSaveHook({commit:async()=>({committed:true})});
 await f.saveHookOptions.commit();
 assert.equal(f.saveStatus.textContent,'تم حفظ التعديلات.');
 f.compositionOptions.onState({state:'signed-out'});
 assert.equal(f.reloads,1,'sign-out must reload the page to clear the previous role runtime');
 await f.bootstrap.stop();
 assert.equal(f.app.hidden,true);
 assert.equal(f.auth.hidden,false);
});


test('bootstrap exposes sign-out and delegates to the auth runtime',async()=>{
 const f=fixture();
 await f.bootstrap.start();
 assert.equal(typeof f.bootstrap.signOut,'function');
 assert.equal(await f.bootstrap.signOut(),'signed-out');
 assert.equal(f.signOutCalls,1);
});

test('manager can create a shareable invitation URL and list employees',async()=>{
 const f=fixture();
 await f.bootstrap.start();
 const invite=await f.bootstrap.createInvite('staff@example.com');
 assert.equal(invite.inviteId,'invite-1');
 assert.match(invite.url,/storeId=manager-1/);
 assert.match(invite.url,/inviteId=invite-1/);
 assert.deepEqual(f.inviteCalls,['staff@example.com']);
 const employees=await f.bootstrap.refreshEmployees();
 assert.equal(employees.length,1);
 const synced=await f.bootstrap.refreshStoreData();
 assert.deepEqual(synced,{refreshed:true,storeId:'manager-1'});
 assert.deepEqual(f.storeSyncCalls,['readback','publish']);
 assert.equal(f.list.children.length,1);
});

test('manager can deactivate and reactivate an employee from the visible employee list',async()=>{
 const f=fixture();
 await f.bootstrap.start();
 await f.bootstrap.refreshEmployees();
 assert.equal(f.list.children.length,1);
 assert.equal(f.list.children[0].children[1].textContent,'تعطيل');
 await f.list.children[0].children[1].listeners.click();
 assert.equal(f.result.textContent,'تم تعطيل حساب الموظف.');
 assert.equal(f.list.children[0].children[1].textContent,'إعادة تفعيل');
 await f.list.children[0].children[1].listeners.click();
 assert.equal(f.result.textContent,'تمت إعادة تفعيل حساب الموظف.');
 assert.equal(f.list.children[0].children[1].textContent,'تعطيل');
});

test('employee session never exposes manager invitation controls',async()=>{
 const f=fixture('employee');
 await f.bootstrap.start();
 assert.equal(f.invite.hidden,true);
 assert.equal(f.bootstrap.status().role,'employee');
 assert.equal(f.body.classList.contains('kh-employee-role'),true);
 await assert.rejects(f.bootstrap.createInvite('other@example.com'),/ACTIVE_MANAGER_SESSION_REQUIRED/);
 await assert.rejects(f.bootstrap.refreshStoreData(),/ACTIVE_MANAGER_SYNC_RUNTIME_REQUIRED/);
 assert.equal(f.employeeSync.hidden,false);
 const refreshed=await f.bootstrap.refreshEmployeeData();
 assert.deepEqual(refreshed,{refreshed:true,storeId:'manager-1'});
 assert.ok(f.storeSyncCalls.includes('employee-refresh'));
 await f.bootstrap.stop();
 assert.equal(f.body.classList.contains('kh-employee-role'),false);
});
