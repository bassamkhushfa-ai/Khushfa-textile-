/* KHUSHFA local-data isolation primitives.
   Prototype only: not loaded by the production app. It never imports legacy keys. */
(function(root){
  "use strict";
  function fail(code){var e=new Error(code);e.code=code;throw e;}
  function clean(value,label){
    if(typeof value!=="string"||!value.trim())fail("invalid-"+label);
    return value.trim();
  }
  function scope(input){
    if(!input||input.authorized!==true)fail("session-not-authorized");
    var uid=clean(input.uid,"uid"),storeId=clean(input.storeId,"store-id");
    var role=input.role;
    if(role!=="manager"&&role!=="employee")fail("invalid-role");
    // Include UID even for employees: same-store sessions never share local caches.
    return "khushfa:v2:"+encodeURIComponent(storeId)+":"+role+":"+encodeURIComponent(uid)+":";
  }
  function mayReadLegacy(input){
    if(!input||input.authorized!==true||input.role!=="manager")return false;
    if(typeof input.uid!=="string"||!input.uid.trim())return false;
    if(typeof input.legacyOwnerUid!=="string"||!input.legacyOwnerUid.trim())return false;
    return input.uid===input.legacyOwnerUid;
  }
  function createStore(storage,input){
    if(!storage||typeof storage.getItem!=="function"||typeof storage.setItem!=="function"||typeof storage.removeItem!=="function")fail("storage-required");
    var prefix=scope(input);
    return Object.freeze({
      key:function(name){return prefix+clean(name,"key");},
      get:function(name){var raw=storage.getItem(prefix+clean(name,"key"));return raw==null?null:raw;},
      set:function(name,value){storage.setItem(prefix+clean(name,"key"),String(value));},
      remove:function(name){storage.removeItem(prefix+clean(name,"key"));},
      clearScope:function(names){
        if(!Array.isArray(names))fail("explicit-key-list-required");
        names.forEach(function(name){storage.removeItem(prefix+clean(name,"key"));});
      }
    });
  }
  root.KHLocalIsolation=Object.freeze({scope:scope,mayReadLegacy:mayReadLegacy,createStore:createStore});
})(typeof window!=="undefined"?window:this);
