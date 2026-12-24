const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const sandbox={};
vm.runInNewContext(fs.readFileSync("js/firebase-singleton-bridge.js","utf8"),sandbox);
const create=sandbox.KHFirebaseSingletonBridge.create;
function fixture(existingApps){
  const calls={imports:0,initializeApp:0,getAuth:0,initializeFirestore:0,getFirestore:0};
  const app={name:"[DEFAULT]",options:{projectId:"khushfa-textile"}};
  const modules={
    app:{
      getApps(){return existingApps===undefined?(calls.initializeApp?[app]:[]):existingApps;},
      initializeApp(config){calls.initializeApp++;return {name:"[DEFAULT]",options:config};}
    },
    auth:{getAuth(a){calls.getAuth++;return {app:a,kind:"auth"};}},
    firestore:{
      persistentMultipleTabManager(){return {kind:"multi-tab"};},
      persistentLocalCache(o){return {options:o};},
      initializeFirestore(a,o){calls.initializeFirestore++;return {app:a,options:o,kind:"db"};},
      getFirestore(a){calls.getFirestore++;return {app:a,kind:"fallback-db"};}
    }
  };
  return {calls,modules,app};
}
(async function(){
  const f=fixture([]);
  const bridge=create({config:{projectId:"khushfa-textile"},async loadModules(){f.calls.imports++;return f.modules;}});
  const [a,b]=await Promise.all([bridge.initialize(),bridge.initialize()]);
  assert.equal(a,b,"concurrent callers must share the same initialization result");
  assert.equal(f.calls.imports,1);
  assert.equal(f.calls.initializeApp,1);
  assert.equal(f.calls.getAuth,1);
  assert.equal(f.calls.initializeFirestore,1);
  assert.equal(f.calls.getFirestore,0);
  assert.equal(a.projectId,"khushfa-textile");
  assert.equal(a.db.kind,"db");
  assert.ok(Object.isFrozen(a));

  const existing=fixture([f.app]);
  const reused=create({config:{projectId:"khushfa-textile"},async loadModules(){return existing.modules;}});
  const reusedServices=await reused.initialize();
  assert.equal(existing.calls.initializeApp,0,"existing default app must be reused");
  assert.equal(reusedServices.auth.app,f.app);

  const mismatch=fixture([{name:"[DEFAULT]",options:{projectId:"other-project"}}]);
  const rejected=create({config:{projectId:"khushfa-textile"},async loadModules(){return mismatch.modules;}});
  await assert.rejects(rejected.initialize(),/different project/);
  assert.equal(mismatch.calls.initializeApp,0);

  const cache=fixture([]);
  cache.modules.firestore.initializeFirestore=()=>{cache.calls.initializeFirestore++;throw new Error("already initialized");};
  const fallback=create({config:{projectId:"khushfa-textile"},async loadModules(){return cache.modules;}});
  const fallbackServices=await fallback.initialize();
  assert.equal(fallbackServices.db.kind,"fallback-db");
  assert.equal(cache.calls.getFirestore,1);

  const partial=fixture([]);
  const broken=create({config:{projectId:"khushfa-textile"},async loadModules(){partial.calls.imports++;throw new Error("module load failed");}});
  await assert.rejects(broken.initialize(),/module load failed/);
  await assert.rejects(broken.initialize(),/module load failed/);
  assert.equal(partial.calls.imports,1,"failed initialization must not retry in the same page");

  console.log("Firebase singleton bridge tests passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
