/* KHUSHFA Firebase SDK module loader.
 * Loads one pinned Firebase SDK module set for injection into the singleton bridge.
 * No Firebase app/auth/db is initialized here.
 */
(function(root){
  "use strict";
  var FILES=Object.freeze({
    app:"firebase-app.js",
    auth:"firebase-auth.js",
    firestore:"firebase-firestore.js"
  });
  function create(options){
    options=options||{};
    if(typeof options.importModule!=="function")throw new TypeError("importModule callback required");
    var approvedBase="https://www.gstatic.com/firebasejs/10.12.2";
    var suppliedBase=String(options.baseUrl||approvedBase).replace(/\/+$/,"");
    if(suppliedBase!==approvedBase)
      throw new Error("UNAPPROVED_FIREBASE_SDK_BASE_URL");
    var base=approvedBase+"/";
    var promise=null;
    function load(){
      if(promise)return promise;
      promise=Promise.all([
        options.importModule(base+FILES.app),
        options.importModule(base+FILES.auth),
        options.importModule(base+FILES.firestore)
      ]).then(function(modules){
        var result={app:modules[0],auth:modules[1],firestore:modules[2]};
        if(!result.app||typeof result.app.initializeApp!=="function"||
           !result.auth||typeof result.auth.getAuth!=="function"||
           !result.firestore||typeof result.firestore.getFirestore!=="function")
          throw new Error("FIREBASE_SDK_MODULE_SHAPE_INVALID");
        return Object.freeze(result);
      });
      return promise;
    }
    return Object.freeze({load:load});
  }
  root.KHFirebaseSdkModuleLoader=Object.freeze({create:create,files:FILES});
  if(typeof module!=="undefined"&&module.exports)module.exports=root.KHFirebaseSdkModuleLoader;
})(typeof window!=="undefined"?window:this);
