/* Auth-first runtime script loader used by index.html.
 * Business modules load only after verified auth and active membership.
 * The legacy firebase-sync.js is deliberately excluded: it subscribes to
 * users/{uid} and owns a second Firebase initialization. A role-aware,
 * store-scoped sync adapter must be injected separately.
 */
(function(root){
  "use strict";
  var manifest=[
    "js/employee-local-isolation.js",
    "js/employee-photo-isolation.js",
    "js/employee-indexeddb-isolation.js",
    "js/photo-store.js",
    "js/measurement-utils.js",
    "js/customer-accounts.js",
    "js/inventory-core.js",
    "js/sales-core.js",
    "js/currency-settings.js",
    "js/stock-group-normalizer.js",
    "js/customer-accounts-ui.js",
    "js/measurement-app.js?v=202612262230",
    "js/service-worker-register.js",
    "js/emoji-compat.js"
  ];
  function create(options){
    options=options||{};
    if(typeof options.loadScript!=="function")throw new TypeError("loadScript callback required");
    if(typeof options.startStoreSync!=="function")throw new TypeError("role-aware store sync adapter required");
    if(typeof options.prepareStorage!=="function")throw new TypeError("account-scoped storage preparation required");
    if(options.isSessionCurrent!==undefined&&typeof options.isSessionCurrent!=="function")throw new TypeError("isSessionCurrent must be a function");
    var started=false,failed=false,loaded=[];
    function assertCurrent(session){
      if(typeof options.isSessionCurrent==="function"&&!options.isSessionCurrent(session)){
        var error=new Error("AUTH_SESSION_STALE");error.code="AUTH_SESSION_STALE";throw error;
      }
    }
    async function start(session){
      if(failed)throw new Error("runtime loader failed; create a fresh loader after resolving the load error");
      if(started)throw new Error("runtime loader already started");
      if(!session||typeof session.uid!=="string"||!session.uid||
         typeof session.storeId!=="string"||!session.storeId||
         typeof session.email!=="string"||!session.email.trim()||
         (session.role!=="manager"&&session.role!=="employee")||
         session.emailVerified!==true||session.membershipActive!==true){
        throw new Error("verified active membership session required");
      }
      started=true;
      var safeSession=Object.freeze({
        uid:session.uid,email:session.email.trim().toLowerCase(),storeId:session.storeId,role:session.role,
        emailVerified:true,membershipActive:true,
        // Preserve the verified legacy-owner marker only for a manager's own UID-scoped store.
        legacyManager:session.role==="manager"&&session.storeId===session.uid&&session.legacyManager===true
      });
      try{
        assertCurrent(safeSession);
        root.__khEmployeeSessionScope=safeSession;
        // Load the isolation primitive before creating the account-scoped facade.
        await options.loadScript(manifest[0],safeSession);
        assertCurrent(safeSession);
        loaded.push(manifest[0]);
        var scopedStorage=await options.prepareStorage(safeSession);
        assertCurrent(safeSession);
        if(!scopedStorage||typeof scopedStorage.getItem!=="function"||
           typeof scopedStorage.setItem!=="function"||typeof scopedStorage.removeItem!=="function"){
          throw new Error("account-scoped storage facade required");
        }
        root.__khLocalStorage=scopedStorage;
        for(var i=1;i<manifest.length;i++){
          assertCurrent(safeSession);
          await options.loadScript(manifest[i],safeSession);
          assertCurrent(safeSession);
          loaded.push(manifest[i]);
        }
        // Never load the legacy firebase-sync.js from this path.
        assertCurrent(safeSession);
        await options.startStoreSync(safeSession);
        assertCurrent(safeSession);
        loaded.push("[injected-role-aware-store-sync]");
        return Object.freeze(loaded.slice());
      }catch(error){
        // A script may already have executed; do not retry and execute it twice.
        failed=true;
        throw error;
      }
    }
    function reset(){
      if(failed)throw new Error("cannot reset a partially loaded runtime; reload the page");
      started=false;loaded=[];
    }
    return Object.freeze({start:start,reset:reset,loaded:function(){return loaded.slice();},failed:function(){return failed;}});
  }
  root.KHRuntimeScriptLoader=Object.freeze({manifest:Object.freeze(manifest.slice()),create:create});
})(typeof window!=="undefined"?window:this);
