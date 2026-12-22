(function(root,factory){
  var api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.KhushfaEmployeeMemberAdmin=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  var alphabet="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  function fail(code,message){var e=new Error(message);e.code=code;return e;}
  function required(v,name){
    var s=String(v==null?"":v).trim();
    if(!s)throw fail("invalid-"+name,name+" is required.");
    return s;
  }
  function randomPassword(cryptoApi){
    if(!cryptoApi||typeof cryptoApi.getRandomValues!=="function")throw fail("secure-random-unavailable","Secure random generation is unavailable.");
    var bytes=new Uint8Array(48);cryptoApi.getRandomValues(bytes);
    var out="";for(var i=0;i<bytes.length;i++)out+=alphabet[bytes[i]%alphabet.length];
    return out;
  }
  async function owner(input){
    var uid=input.ownerAuth&&input.ownerAuth.currentUser&&input.ownerAuth.currentUser.uid;
    if(!uid)throw fail("not-signed-in","The owner must be signed in.");
    var ref=input.sdk.doc(input.db,"workspaces",input.workspaceId,"members",uid);
    var snap=await input.sdk.getDoc(ref);
    if(!snap.exists()||snap.data().active!==true||snap.data().role!=="owner")
      throw fail("not-owner","Only an active workspace owner can manage employees.");
    return uid;
  }
  function validate(input){
    if(!input||!input.db||!input.sdk||!input.ownerAuth)throw fail("invalid-arguments","Database, Firestore SDK and owner authentication are required.");
    required(input.workspaceId,"workspace-id");
    ["doc","getDoc","getDocs","collection","setDoc","updateDoc","serverTimestamp"].forEach(function(k){
      if(typeof input.sdk[k]!=="function")throw fail("invalid-sdk","Firestore SDK is missing "+k+".");
    });
  }
  async function listEmployees(input){
    validate(input);
    await owner(input);
    var ref=input.sdk.collection(input.db,"workspaces",input.workspaceId,"members");
    var snap=await input.sdk.getDocs(ref),rows=[];
    snap.forEach(function(d){
      var x=d.data()||{};
      if(x.role==="employee")rows.push({uid:d.id,email:String(x.email||""),active:x.active===true,createdAt:x.createdAt||null,updatedAt:x.updatedAt||null});
    });
    return rows;
  }
  async function createEmployee(input){
    validate(input);
    var email=required(input.email,"email").toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw fail("invalid-email","Enter a valid employee email address.");
    var ownerUid=await owner(input);
    var A=input.authSdk||{};
    ["initializeApp","getAuth","createUserWithEmailAndPassword","sendPasswordResetEmail","deleteUser","deleteApp"].forEach(function(k){
      if(typeof A[k]!=="function")throw fail("invalid-auth-sdk","Firebase Auth SDK is missing "+k+".");
    });
    var app=null,auth=null,credential=null,memberCreated=false;
    try{
      app=A.initializeApp(input.firebaseConfig,"khushfa-employee-"+Date.now()+"-"+Math.random().toString(36).slice(2,8));
      auth=A.getAuth(app);
      credential=await A.createUserWithEmailAndPassword(auth,email,randomPassword(input.crypto));
      var uid=credential.user.uid;
      var memberRef=input.sdk.doc(input.db,"workspaces",input.workspaceId,"members",uid);
      await input.sdk.setDoc(memberRef,{
        role:"employee",active:true,email:email,
        createdAt:input.sdk.serverTimestamp(),createdBy:ownerUid
      });
      memberCreated=true;
      try{
        await A.sendPasswordResetEmail(auth,email);
        return {status:"created",uid:uid,email:email,passwordSetup:"reset-email-sent"};
      }catch(resetError){
        return {status:"created-reset-email-failed",uid:uid,email:email,passwordSetup:"send-reset-link-again",errorCode:resetError&&resetError.code||"reset-email-failed"};
      }
    }catch(error){
      if(credential&&credential.user&&!memberCreated){
        try{await A.deleteUser(credential.user);}catch(cleanupError){
          error.cleanupCode=cleanupError&&cleanupError.code||"auth-cleanup-failed";
        }
      }
      throw error;
    }finally{
      if(auth&&A.signOut){try{await A.signOut(auth);}catch(ignore){}}
      if(app){try{await A.deleteApp(app);}catch(ignore){}}
    }
  }
  async function setEmployeeActive(input){
    validate(input);
    var ownerUid=await owner(input),employeeUid=required(input.employeeUid,"employee-uid");
    if(employeeUid===ownerUid)throw fail("cannot-disable-owner","The owner account cannot be disabled here.");
    if(typeof input.active!=="boolean")throw fail("invalid-active","Active must be true or false.");
    var ref=input.sdk.doc(input.db,"workspaces",input.workspaceId,"members",employeeUid);
    await input.sdk.updateDoc(ref,{
      active:input.active,updatedAt:input.sdk.serverTimestamp(),updatedBy:ownerUid
    });
    return {status:"updated",uid:employeeUid,active:input.active};
  }
  return {listEmployees:listEmployees,createEmployee:createEmployee,setEmployeeActive:setEmployeeActive};
});
