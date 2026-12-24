/* Prototype only: identity-scoped photo database. Does not read or modify legacy khushfa-measure. */
(function(g){
  "use strict";
  function token(value,label){
    if(typeof value!=="string"||!value.trim()) throw new Error(label+" is required");
    return encodeURIComponent(value.trim());
  }
  function databaseName(scope){
    if(!scope) throw new Error("session scope is required");
    return "khushfa-measure-v2-"+token(scope.storeId,"storeId")+"-"+token(scope.role,"role")+"-"+token(scope.uid,"uid");
  }
  function open(scope){
    var name=databaseName(scope);
    return new Promise(function(resolve,reject){
      var request=indexedDB.open(name,1);
      request.onupgradeneeded=function(){
        if(!request.result.objectStoreNames.contains("photos")) request.result.createObjectStore("photos");
      };
      request.onsuccess=function(){resolve(request.result);};
      request.onerror=function(){reject(request.error||new Error("photo database open failed"));};
      request.onblocked=function(){reject(new Error("photo database upgrade blocked"));};
    });
  }
  g.KhushfaEmployeePhotoIsolation={databaseName:databaseName,open:open};
  if(typeof module!=="undefined"&&module.exports) module.exports=g.KhushfaEmployeePhotoIsolation;
})(typeof globalThis!=="undefined"?globalThis:this);
