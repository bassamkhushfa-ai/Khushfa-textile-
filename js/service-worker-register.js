if("serviceWorker" in navigator){
  var hadController=!!navigator.serviceWorker.controller;
  var reloaded=false;
  function refreshRegistration(reg){
    if(reg&&typeof reg.update==="function"){
      reg.update().catch(function(){});
    }
  }
  navigator.serviceWorker.addEventListener("controllerchange",function(){
    if(hadController&&!reloaded){
      reloaded=true;
      location.reload();
    }
  });
  window.addEventListener("load",function(){
    navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).then(function(reg){
      refreshRegistration(reg);
      if(reg.waiting){
        try{reg.waiting.postMessage({type:"SKIP_WAITING"});}catch(e){}
      }
    }).catch(function(){});
  });
  window.addEventListener("pageshow",function(){
    navigator.serviceWorker.getRegistration("./").then(refreshRegistration).catch(function(){});
  });
  document.addEventListener("visibilitychange",function(){
    if(document.visibilityState==="visible"){
      navigator.serviceWorker.getRegistration("./").then(refreshRegistration).catch(function(){});
    }
  });
}
