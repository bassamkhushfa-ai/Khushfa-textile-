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
  function createStorageFacade(storage,input){
    if(!storage||typeof storage.getItem!=="function"||typeof storage.setItem!=="function"||typeof storage.removeItem!=="function")fail("storage-required");
    var prefix=scope(input),legacy=mayReadLegacy(input);
    function names(){
      var out=[],seen={};
      if(typeof storage.key!=="function")return out;
      var count=0;try{count=Number(storage.length)||0;}catch(e){count=0;}
      for(var i=0;i<count;i++){
        var raw;try{raw=storage.key(i);}catch(e){raw=null;}
        if(typeof raw!=="string")continue;
        var name=null;
        if(raw.indexOf(prefix)===0)name=raw.slice(prefix.length);
        else if(legacy)name=raw;
        if(name!==null&&name&&!seen[name]){seen[name]=1;out.push(name);}
      }
      return out;
    }
    var facade={
      getItem:function(name){
        name=clean(name,"key");
        var value=storage.getItem(prefix+name);
        if(value!==null&&value!==undefined)return value;
        return legacy?storage.getItem(name):null;
      },
      setItem:function(name,value){storage.setItem(prefix+clean(name,"key"),String(value));},
      removeItem:function(name){storage.removeItem(prefix+clean(name,"key"));},
      key:function(index){var all=names();return Number.isInteger(index)&&index>=0&&index<all.length?all[index]:null;},
      clear:function(){
        var all=names();
        all.forEach(function(name){storage.removeItem(prefix+name);});
      }
    };
    Object.defineProperty(facade,"length",{enumerable:true,get:function(){return names().length;}});
    return Object.freeze(facade);
  }
  root.KHLocalIsolation=Object.freeze({scope:scope,mayReadLegacy:mayReadLegacy,createStore:createStore,createStorageFacade:createStorageFacade});
})(typeof window!=="undefined"?window:this);
