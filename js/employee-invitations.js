/* KHUSHFA invitation protocol helpers — pure prototype, not wired to Firebase runtime.
   The returned acceptance writes MUST be committed in one Firestore transaction/batch.
   Firestore rules remain the authorization boundary. */
(function(root){
  "use strict";
  var MAX_AGE_MS=30*24*60*60*1000;
  function fail(code){var e=new Error(code);e.code=code;throw e;}
  function email(value){
    if(typeof value!=="string")fail("invalid-email");
    var v=value.trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))fail("invalid-email");
    return v;
  }
  function time(value){
    var n=value instanceof Date?value.getTime():Number(value);
    if(!Number.isFinite(n))fail("invalid-time");
    return n;
  }
  function createInvitation(input){
    if(!input||typeof input.storeId!=="string"||!input.storeId.trim())fail("missing-store-id");
    if(typeof input.managerUid!=="string"||!input.managerUid.trim())fail("missing-manager-uid");
    if(input.managerActive!==true||input.managerRole!=="manager")fail("manager-required");
    if(typeof input.inviteId!=="string"||!input.inviteId.trim())fail("missing-invite-id");
    var now=time(input.now),expires=now+MAX_AGE_MS;
    return Object.freeze({
      storeId:input.storeId,
      inviteId:input.inviteId,
      record:Object.freeze({
        email:email(input.email),
        role:"employee",
        status:"pending",
        createdAt:now,
        createdBy:input.managerUid,
        expiresAt:expires
      })
    });
  }
  function prepareAcceptance(input){
    if(!input||!input.user||typeof input.user.uid!=="string"||!input.user.uid.trim())fail("auth-required");
    if(input.user.emailVerified!==true)fail("email-not-verified");
    if(typeof input.storeId!=="string"||!input.storeId.trim())fail("missing-store-id");
    if(typeof input.inviteId!=="string"||!input.inviteId.trim())fail("missing-invite-id");
    var inv=input.invitation;
    if(!inv||typeof inv!=="object")fail("invitation-not-found");
    if(inv.status!=="pending")fail("invitation-not-pending");
    var invited=email(inv.email),actual=email(input.user.email);
    if(invited!==actual)fail("invitation-email-mismatch");
    var now=time(input.now),expires=time(inv.expiresAt);
    if(expires<=now)fail("invitation-expired");
    if(expires-now>MAX_AGE_MS)fail("invitation-expiry-invalid");
    return Object.freeze({
      storeId:input.storeId,
      inviteId:input.inviteId,
      memberUid:input.user.uid,
      inviteUpdate:Object.freeze({
        status:"accepted",
        acceptedBy:input.user.uid,
        acceptedAt:now
      }),
      membershipCreate:Object.freeze({
        uid:input.user.uid,
        email:invited,
        role:"employee",
        active:true,
        inviteId:input.inviteId,
        createdAt:now
      }),
      atomic:true
    });
  }
  root.KHEmployeeInvitations=Object.freeze({
    maxAgeMs:MAX_AGE_MS,
    normalizeEmail:email,
    createInvitation:createInvitation,
    prepareAcceptance:prepareAcceptance
  });
  if(typeof module!=="undefined"&&module.exports)module.exports=root.KHEmployeeInvitations;
})(typeof window!=="undefined"?window:this);
