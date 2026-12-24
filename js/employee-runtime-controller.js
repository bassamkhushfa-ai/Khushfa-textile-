/* KHUSHFA auth-first runtime controller.
   Prototype only: not wired into index.html or production scripts. */
(function(root){
  "use strict";
  function create(options){
    options=options||{};
    var gate=options.gate;
    if(!gate||typeof gate.verify!=="function"||typeof gate.reset!=="function")throw new TypeError("session gate required");
    ["resolveStoreId","loadMembership","startRuntime","stopRuntime"].forEach(function(k){
      if(typeof options[k]!=="function")throw new TypeError(k+" callback required");
    });
    var generation=0,running=false,current={state:"signed-out",uid:null,role:null,storeId:null};
    function publish(state,user,decision){
      current=Object.freeze({
        state:state,
        uid:user&&user.uid||null,
        role:decision&&decision.allowed?decision.role:null,
        storeId:decision&&decision.allowed?decision.storeId:null,
        authorized:!!(decision&&decision.allowed)
      });
      if(typeof options.onState==="function")options.onState(current);
      return current;
    }
    function stop(){
      gate.reset();
      if(running){running=false;options.stopRuntime();}
    }
    async function handleAuthState(user){
      var ticket=++generation;
      stop();
      if(!user||!user.uid)return publish("signed-out",null,null);
      publish("authenticated-unverified",user,null);
      if(user.emailVerified!==true){
        return publish("email-unverified",user,null);
      }
      publish("membership-pending",user,null);
      try{
        var storeId=await options.resolveStoreId(user);
        if(ticket!==generation)return current;
        if(typeof storeId!=="string"||!storeId.trim())return publish("denied",user,null);
        var decision=await gate.verify({uid:user.uid,email:user.email||"",storeId:storeId},options.loadMembership);
        if(ticket!==generation)return current;
        if(!decision.allowed)return publish("denied",user,null);
        publish("starting",user,decision);
        await options.startRuntime(decision,user);
        if(ticket!==generation){options.stopRuntime();return current;}
        running=true;
        return publish("authorized",user,decision);
      }catch(e){
        if(ticket!==generation)return current;
        stop();
        return publish("error",user,null);
      }
    }
    return Object.freeze({
      handleAuthState:handleAuthState,
      status:function(){return current;},
      reset:function(){
        generation++;stop();return publish("signed-out",null,null);
      }
    });
  }
  root.KHEmployeeRuntimeController=Object.freeze({create:create});
})(typeof window!=="undefined"?window:this);
