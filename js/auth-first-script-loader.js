/* Runtime script loader prototype. Not connected to index.html.
 * It only loads application scripts after verified auth and active membership.
 */
(function(root){
  "use strict";
  var manifest=[
    "js/photo-store.js",
    "js/measurement-utils.js",
    "js/customer-accounts.js",
    "js/inventory-core.js",
    "js/sales-core.js",
    "js/currency-settings.js",
    "js/customer-accounts-ui.js",
    "js/measurement-app.js",
    "js/firebase-sync.js"
  ];
  function create(options){
    options=options||{};
    if(typeof options.loadScript!=="function")throw new TypeError("loadScript callback required");
    var started=false,failed=false,loaded=[];
    async function start(session){
      if(failed)throw new Error("runtime loader failed; create a fresh loader after resolving the load error");
      if(started)throw new Error("runtime loader already started");
      if(!session||typeof session.uid!=="string"||!session.uid||
         typeof session.storeId!=="string"||!session.storeId||
         (session.role!=="manager"&&session.role!=="employee")||
         session.emailVerified!==true||session.membershipActive!==true){
        throw new Error("verified active membership session required");
      }
      started=true;
      try{
        for(var i=0;i<manifest.length;i++){
          await options.loadScript(manifest[i],Object.freeze({
            uid:session.uid,storeId:session.storeId,role:session.role,
            emailVerified:true,membershipActive:true
          }));
          loaded.push(manifest[i]);
        }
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
