const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const rawData=new Map([["khushfa-jobs-v1","legacy-owner-data"]]);
const rawStorage={
  getItem:key=>rawData.has(key)?rawData.get(key):null,
  setItem:(key,value)=>rawData.set(key,String(value)),
  removeItem:key=>rawData.delete(key),
  key:index=>Array.from(rawData.keys())[index]||null,
  get length(){return rawData.size;}
};
const sandbox={localStorage:rawStorage};
vm.runInNewContext(fs.readFileSync("js/auth-first-script-loader.js","utf8"),sandbox);
const api=sandbox.KHRuntimeScriptLoader;
const normalizedManifest=Array.from(api.manifest,path=>path.split("?")[0]);
(async function(){
  const calls=[];
  let scopedStorage;
  const loader=api.create({
    async prepareStorage(session){
      calls.push({path:"[storage]",session});
      assert.equal(typeof sandbox.KHLocalIsolation.createStorageFacade,"function",
        "local isolation helper must load before storage preparation");
      scopedStorage=sandbox.KHLocalIsolation.createStorageFacade(sandbox.localStorage,{
        authorized:true,uid:session.uid,storeId:session.storeId,role:session.role,legacyOwnerUid:session.storeId
      });
      return scopedStorage;
    },
    async loadScript(path,session){
      calls.push({path,session});
      if(path==="js/employee-local-isolation.js"){
        vm.runInNewContext(fs.readFileSync(path,"utf8"),sandbox);
      }else{
        assert.equal(sandbox.__khLocalStorage,scopedStorage,"scoped storage must exist before app scripts load");
      }
    },
    async startStoreSync(session){calls.push({path:"[store-sync]",session});}
  });
  await assert.rejects(loader.start(null),/verified active membership/);
  await assert.rejects(loader.start({uid:"u",storeId:"s",role:"employee"}),/verified active membership/);
  await assert.rejects(loader.start({uid:"u",storeId:"s",role:"employee",emailVerified:true,membershipActive:false}),/verified active membership/);
  await assert.rejects(loader.start({uid:"u",storeId:"s",role:"employee",emailVerified:false,membershipActive:true}),/verified active membership/);
  await assert.rejects(loader.start({uid:"u",storeId:"s",role:"admin",emailVerified:true,membershipActive:true}),/verified active membership/);
  assert.equal(calls.length,0,"no script may load without verified auth and active membership");
  const session={uid:"employee-uid",email:"staff@example.com",storeId:"manager-uid",role:"employee",emailVerified:true,membershipActive:true};
  const result=await loader.start(session);
  assert.deepEqual(Array.from(result),Array.from(api.manifest).concat("[injected-role-aware-store-sync]"));
  assert.deepEqual(calls.map(x=>x.path),[api.manifest[0],"[storage]"].concat(Array.from(api.manifest.slice(1)),["[store-sync]"]));
  assert.equal(sandbox.__khLocalStorage,scopedStorage);
  assert.equal(sandbox.__khEmployeeSessionScope.uid,session.uid);
  assert.equal(sandbox.__khEmployeeSessionScope.role,session.role);
  assert.ok(!api.manifest.includes("js/firebase-sync.js"),"legacy UID sync must never be loaded by auth-first boot");
  assert.ok(normalizedManifest.indexOf("js/stock-group-normalizer.js")<normalizedManifest.indexOf("js/measurement-app.js"),"stock group normalizer must load before the inventory app");
  assert.ok(calls.every(x=>x.session.uid==="employee-uid"&&x.session.email==="staff@example.com"&&x.session.role==="employee"&&x.session.emailVerified===true&&x.session.membershipActive===true));
  assert.equal(loader.loaded().length,api.manifest.length+1);
  assert.equal(calls.find(x=>x.path==="[store-sync]").session.legacyManager,false,
    "employee sessions must not receive the legacy manager compatibility marker");

  let managerRuntimeSession=null;
  const managerLoader=api.create({
    async prepareStorage(){return scopedStorage;},
    async loadScript(){},
    async startStoreSync(value){managerRuntimeSession=value;}
  });
  const managerSession={uid:"manager-uid",email:"owner@example.com",storeId:"manager-uid",
    role:"manager",emailVerified:true,membershipActive:true,legacyManager:true};
  await managerLoader.start(managerSession);
  assert.equal(managerRuntimeSession.legacyManager,true,
    "verified UID-scoped legacy manager marker must reach the store runtime");
  const mismatchedManagerLoader=api.create({
    async prepareStorage(){return scopedStorage;},
    async loadScript(){},
    async startStoreSync(value){managerRuntimeSession=value;}
  });
  await mismatchedManagerLoader.start({...managerSession,storeId:"another-store"});
  assert.equal(managerRuntimeSession.legacyManager,false,
    "legacy manager marker must be stripped when storeId differs from the manager UID");
  await assert.rejects(loader.start(session),/already started/);
  loader.reset();
  assert.equal(loader.loaded().length,0);

  const failedCalls=[];
  const failedLoader=api.create({
    async prepareStorage(){failedCalls.push("[storage]");return scopedStorage;},
    async loadScript(path){failedCalls.push(path);if(failedCalls.length===3)throw new Error("load failed");},
    async startStoreSync(){failedCalls.push("[store-sync]");}
  });
  await assert.rejects(failedLoader.start(session),/load failed/);
  assert.equal(failedLoader.failed(),true);
  await assert.rejects(failedLoader.start(session),/create a fresh loader/);
  assert.throws(()=>failedLoader.reset(),/reload the page/);
  assert.equal(failedCalls.length,3,"partial script loading must not be retried in the same page");
  let current=true, staleSyncStarted=false, staleStoragePrepared=false;
  const staleLoader=api.create({
    isSessionCurrent(){return current;},
    async prepareStorage(){staleStoragePrepared=true;return scopedStorage;},
    async loadScript(path){
      if(path===api.manifest[0]) current=false;
    },
    async startStoreSync(){staleSyncStarted=true;}
  });
  await assert.rejects(staleLoader.start(session),/AUTH_SESSION_STALE/);
  assert.equal(staleStoragePrepared,false,"storage for a stale account must not be prepared");
  assert.equal(staleSyncStarted,false,"stale account must never start shared-store sync");
  assert.equal(staleLoader.failed(),true,"partial stale-session loading must require a clean page reload");

  console.log("Auth-first script loader tests passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
