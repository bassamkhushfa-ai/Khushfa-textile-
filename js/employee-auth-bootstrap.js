/* KHUSHFA auth bootstrap state machine — isolated prototype, not loaded by runtime.
   It deliberately grants no access until the membership gate verifies the session. */
(function(root){
  "use strict";
  var STATES={
    SIGNED_OUT:"signed-out",
    SIGNING_IN:"signing-in",
    AUTH_UNVERIFIED:"authenticated-unverified",
    MEMBERSHIP_PENDING:"membership-pending",
    AUTHORIZED:"authorized",
    DENIED:"denied",
    ERROR:"error"
  };
  function snapshot(state,session,decision){
    return Object.freeze({
      state:state,
      uid:session&&session.uid||null,
      role:decision&&decision.allowed?decision.role:null,
      storeId:decision&&decision.allowed?decision.storeId:null,
      mayStartApp:state===STATES.AUTHORIZED,
      mayStartSync:state===STATES.AUTHORIZED
    });
  }
  function create(gate){
    if(!gate||typeof gate.verify!=="function"||typeof gate.reset!=="function")
      throw new TypeError("A compatible employee session gate is required");
    var generation=0,session=null,current=snapshot(STATES.SIGNED_OUT,null,null);
    function publish(state,decision){current=snapshot(state,session,decision);return current;}
    return Object.freeze({
      states:STATES,
      status:function(){return current;},
      beginSignIn:function(){
        generation++;session=null;gate.reset();
        return publish(STATES.SIGNING_IN,null);
      },
      acceptAuth:function(user){
        generation++;gate.reset();session=null;
        if(!user||!user.uid){return publish(STATES.SIGNED_OUT,null);}
        session={uid:user.uid,email:user.email||"",emailVerified:user.emailVerified===true};
        if(!session.emailVerified)return publish(STATES.AUTH_UNVERIFIED,null);
        return publish(STATES.MEMBERSHIP_PENDING,null);
      },
      verifyMembership:async function(storeId,loadMembership){
        var ticket=generation;
        if(!session||!session.emailVerified)return publish(STATES.DENIED,{allowed:false});
        var identity={uid:session.uid,email:session.email,storeId:storeId};
        var result=await gate.verify(identity,loadMembership);
        if(ticket!==generation)return current;
        return publish(result.allowed?STATES.AUTHORIZED:STATES.DENIED,result);
      },
      signOut:function(){
        generation++;session=null;gate.reset();
        return publish(STATES.SIGNED_OUT,null);
      }
    });
  }
  root.KHAuthBootstrap={create:create,STATES:STATES};
})(typeof window!=="undefined"?window:this);
