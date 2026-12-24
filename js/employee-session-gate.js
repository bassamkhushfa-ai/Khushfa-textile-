/* KHUSHFA employee session gate — isolated prototype, not loaded by the app.
   The caller must obtain storeId from a trusted bootstrap source.
   Never fall back to legacy users/{uid} sync when resolution fails. */
(function(root){
  "use strict";
  var ROLES={manager:true,employee:true};
  function deny(reason){return Object.freeze({allowed:false,reason:reason,uid:null,storeId:null,role:null});}
  function validateIdentity(identity){
    if(!identity||typeof identity.uid!=="string"||!identity.uid.trim())return deny("missing-auth-identity");
    if(typeof identity.email!=="string"||!identity.email.trim())return deny("missing-auth-email");
    if(typeof identity.storeId!=="string"||!identity.storeId.trim())return deny("missing-trusted-store-id");
    return null;
  }
  function validateMembership(identity,membership){
    var invalid=validateIdentity(identity);if(invalid)return invalid;
    if(!membership||typeof membership!=="object")return deny("membership-not-found");
    if(membership.uid!==identity.uid)return deny("membership-uid-mismatch");
    if(String(membership.email||"").toLowerCase()!==identity.email.toLowerCase())return deny("membership-email-mismatch");
    if(membership.active!==true)return deny("membership-inactive");
    if(!ROLES[membership.role])return deny("membership-role-invalid");
    return Object.freeze({allowed:true,reason:"verified",uid:identity.uid,storeId:identity.storeId,role:membership.role});
  }
  function createGate(){
    var current=deny("not-verified"),generation=0;
    return Object.freeze({
      status:function(){return current;},
      reset:function(){generation++;current=deny("session-reset");return current;},
      verify:async function(identity,loadMembership){
        var ticket=++generation;
        current=deny("verification-pending");
        var bad=validateIdentity(identity);
        if(bad){current=bad;return current;}
        if(typeof loadMembership!=="function"){current=deny("membership-loader-missing");return current;}
        try{
          var membership=await loadMembership(identity.storeId,identity.uid);
          if(ticket!==generation)return deny("stale-session-result");
          current=validateMembership(identity,membership);
          return current;
        }catch(e){
          if(ticket!==generation)return deny("stale-session-result");
          current=deny("membership-verification-failed");
          return current;
        }
      }
    });
  }
  root.KSEmployeeSessionGate=Object.freeze({create:createGate,validateMembership:validateMembership});
})(typeof window!=="undefined"?window:this);
