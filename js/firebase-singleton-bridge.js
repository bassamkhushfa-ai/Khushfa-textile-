/* KHUSHFA Firebase singleton bridge prototype.
 * Not loaded by index.html. Creates/reuses one Firebase app and one Auth/Firestore pair.
 * SDK modules are injected so the lifecycle can be tested without touching production.
 */
(function(root){
  "use strict";
  function create(options){
    options=options||{};
    if(!options.config||typeof options.config.projectId!=="string"||!options.config.projectId)
      throw new TypeError("Firebase config with projectId required");
    if(typeof options.loadModules!=="function")
      throw new TypeError("loadModules callback required");
    var config=Object.freeze(Object.assign({},options.config));
    var promise=null;
    function sameProject(app){
      return !!(app&&app.options&&app.options.projectId===config.projectId);
    }
    function initialize(){
      if(promise)return promise;
      promise=Promise.resolve().then(options.loadModules).then(function(modules){
        if(!modules||!modules.app||!modules.auth||!modules.firestore)
          throw new Error("Firebase App, Auth and Firestore modules are required");
        var A=modules.app,H=modules.auth,F=modules.firestore;
        var apps=typeof A.getApps==="function"?A.getApps():[];
        var app;
        if(apps.length){
          app=apps.find(function(item){return item&&item.name==="[DEFAULT]";})||null;
          if(!app)throw new Error("A named Firebase app exists; refusing to create an ambiguous default app");
          if(!sameProject(app))throw new Error("Existing Firebase app belongs to a different project");
        }else{
          app=A.initializeApp(config);
        }
        var auth=H.getAuth(app),db;
        try{
          if(typeof F.initializeFirestore!=="function"||
             typeof F.persistentLocalCache!=="function"||
             typeof F.persistentMultipleTabManager!=="function")
            throw new Error("Persistent Firestore cache API unavailable");
          db=F.initializeFirestore(app,{
            localCache:F.persistentLocalCache({
              tabManager:F.persistentMultipleTabManager()
            })
          });
        }catch(cacheError){
          // An already initialized Firestore instance is reused. Do not clear or
          // replace its cache; if no instance exists, getFirestore initializes default.
          db=F.getFirestore(app);
        }
        return Object.freeze({
          app:app,auth:auth,db:db,
          appSdk:A,authSdk:H,firestoreSdk:F,
          projectId:config.projectId
        });
      }).catch(function(error){
        // A failed initialization is sticky for this page; callers must reload
        // rather than risk partially initializing Firebase twice.
        throw error;
      });
      return promise;
    }
    return Object.freeze({initialize:initialize,projectId:config.projectId});
  }
  root.KHFirebaseSingletonBridge=Object.freeze({create:create});
  if(typeof module!=="undefined"&&module.exports)module.exports=root.KHFirebaseSingletonBridge;
})(typeof window!=="undefined"?window:this);
