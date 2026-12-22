"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("../js/employee-member-admin.js");

function fixture(){
  const members=new Map([["owner-1",{role:"owner",active:true}]]);
  const accounts=new Map();
  let next=0;
  const sdk={
    doc:function(db){return Array.prototype.slice.call(arguments,1).join("/");},
    collection:function(db){return Array.prototype.slice.call(arguments,1).join("/");},
    getDoc:async function(ref){const id=ref.split("/").pop(),v=members.get(id);return {exists:()=>!!v,data:()=>v};},
    getDocs:async function(){return {forEach:function(fn){members.forEach((v,k)=>fn({id:k,data:()=>v}));}};},
    setDoc:async function(ref,data){members.set(ref.split("/").pop(),data);},
    updateDoc:async function(ref,data){const id=ref.split("/").pop();if(!members.has(id))throw Object.assign(new Error("missing"),{code:"not-found"});members.set(id,Object.assign({},members.get(id),data));},
    serverTimestamp:function(){return "STAMP";}
  };
  const authSdk={
    initializeApp:function(config,name){return {name:name};},
    getAuth:function(app){return {app:app};},
    createUserWithEmailAndPassword:async function(auth,email,password){
      const uid="employee-"+(++next);accounts.set(uid,{email:email,password:password,auth:auth});return {user:{uid:uid}};
    },
    sendPasswordResetEmail:async function(auth,email){return true;},
    deleteUser:async function(user){accounts.delete(user.uid);},
    deleteApp:async function(app){},
    signOut:async function(auth){}
  };
  const input={
    db:{},sdk:sdk,workspaceId:"workspace-1",ownerAuth:{currentUser:{uid:"owner-1"}},
    authSdk:authSdk,firebaseConfig:{projectId:"demo"},
    crypto:{getRandomValues:function(bytes){for(let i=0;i<bytes.length;i++)bytes[i]=i+1;return bytes;}}
  };
  return {input:input,members:members,accounts:accounts};
}

test("owner creates a separate employee account and sends password setup email",async()=>{
  const f=fixture();
  const result=await admin.createEmployee(Object.assign({},f.input,{email:"staff@example.com"}));
  assert.equal(result.status,"created");
  assert.equal(result.passwordSetup,"reset-email-sent");
  assert.equal(result.email,"staff@example.com");
  assert.equal(f.members.get(result.uid).role,"employee");
  assert.equal(f.members.get(result.uid).active,true);
  assert.equal(f.members.get(result.uid).createdBy,"owner-1");
  assert.equal(f.accounts.get(result.uid).password.length,48);
  assert.equal("password" in result,false);
});

test("employee can be disabled and re-enabled by the owner",async()=>{
  const f=fixture();
  f.members.set("employee-1",{role:"employee",active:true});
  await admin.setEmployeeActive(Object.assign({},f.input,{employeeUid:"employee-1",active:false}));
  assert.equal(f.members.get("employee-1").active,false);
  await admin.setEmployeeActive(Object.assign({},f.input,{employeeUid:"employee-1",active:true}));
  assert.equal(f.members.get("employee-1").active,true);
});

test("helper rejects invalid email and owner self-disable",async()=>{
  const f=fixture();
  await assert.rejects(()=>admin.createEmployee(Object.assign({},f.input,{email:"not-an-email"})),{code:"invalid-email"});
  await assert.rejects(()=>admin.setEmployeeActive(Object.assign({},f.input,{employeeUid:"owner-1",active:false})),{code:"cannot-disable-owner"});
});

test("non-owner cannot create employee account",async()=>{
  const f=fixture();
  f.input.ownerAuth.currentUser.uid="employee-1";
  await assert.rejects(()=>admin.createEmployee(Object.assign({},f.input,{email:"staff@example.com"})),{code:"not-owner"});
  assert.equal(f.accounts.size,0);
});
