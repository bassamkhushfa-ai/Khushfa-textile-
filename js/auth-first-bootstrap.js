/* KHUSHFA auth-first bootstrap prototype.
 * This module is deliberately not loaded by index.html yet.
 * Firebase Auth, membership reads, and runtime loading are injected adapters.
 */
(function(root){
  "use strict";
  function create(options){
    options=options||{};
    ["subscribeAuth","resolveMembership","loadRuntime","stopRuntime","onState"].forEach(function(k){
      if(typeof options[k]!=="function") throw new TypeError(k+" callback required");
    });
    var generation=0,unsubscribe=null,runtimeStarted=false;
    var state=Object.freeze({status:"idle",uid:null,role:null,storeId:null});
    function publish(status,user,membership){
      state=Object.freeze({
        status:status,
        uid:user&&user.uid||null,
        role:membership&&membership.role||null,
        storeId:membership&&membership.storeId||null
      });
      options.onState(state);
      return state;
    }
    function stopCurrent(){
      generation++;
      if(unsubscribe){unsubscribe();unsubscribe=null;}
      if(runtimeStarted){runtimeStarted=false;options.stopRuntime();}
    }
    async function handleUser(user,ticket){
      if(ticket!==generation)return state;
      if(!user||!user.uid){
        if(runtimeStarted){runtimeStarted=false;options.stopRuntime();}
        return publish("signed-out",null,null);
      }
      if(runtimeStarted){runtimeStarted=false;options.stopRuntime();}
      publish("auth-resolved",user,null);
      if(user.emailVerified!==true)return publish("email-unverified",user,null);
      publish("membership-check",user,null);
      try{
        var membership=await options.resolveMembership(user);
        if(ticket!==generation)return state;
        if(!membership||membership.active!==true||
           typeof membership.storeId!=="string"||!membership.storeId.trim()||
           (membership.role!=="manager"&&membership.role!=="employee")){
          return publish("access-denied",user,null);
        }
        var email=String(user.email||"").trim().toLowerCase();\n        if(!email)return publish("access-denied",user,null);\n        var session=Object.freeze({uid:user.uid,email:email,storeId:membership.storeId,role:membership.role,emailVerified:true,membershipActive:true});
        publish("runtime-loading",user,session);
        await options.loadRuntime(session);
        if(ticket!==generation){options.stopRuntime();return state;}
        runtimeStarted=true;
        return publish("ready",user,session);
      }catch(error){
        if(ticket!==generation)return state;
        if(runtimeStarted){runtimeStarted=false;options.stopRuntime();}
        return publish("error",user,null);
      }
    }
    function start(){
      if(unsubscribe)return;
      publish("waiting-auth",null,null);
      unsubscribe=options.subscribeAuth(function(user){
        var ticket=++generation;
        if(runtimeStarted){runtimeStarted=false;options.stopRuntime();}
        handleUser(user,ticket);
      });
    }
    function stop(){
      stopCurrent();
      publish("stopped",null,null);
    }
    return Object.freeze({start:start,stop:stop,status:function(){return state;}});
  }
  root.KHAuthFirstBootstrap=Object.freeze({create:create});
})(typeof window!=="undefined"?window:this);
