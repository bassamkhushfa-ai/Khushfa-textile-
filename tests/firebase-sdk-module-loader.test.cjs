const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const sandbox={};
vm.runInNewContext(fs.readFileSync("js/firebase-sdk-module-loader.js","utf8"),sandbox);
const create=sandbox.KHFirebaseSdkModuleLoader.create;
(async function(){
  const calls=[];
  const modules={
    "firebase-app.js":{initializeApp(){}},
    "firebase-auth.js":{getAuth(){}},
    "firebase-firestore.js":{getFirestore(){}}
  };
  const loader=create({importModule:async url=>{
    calls.push(url);
    const key=url.slice(url.lastIndexOf("/")+1);
    return modules[key];
  }});
  const [a,b]=await Promise.all([loader.load(),loader.load()]);
  assert.equal(a,b,"parallel callers share one module set");
  assert.equal(calls.length,3,"each SDK module imports once");
  assert.ok(calls.every(url=>url.startsWith("https://www.gstatic.com/firebasejs/10.12.2/")));
  assert.equal(a.app,modules["firebase-app.js"]);
  assert.equal(a.auth,modules["firebase-auth.js"]);
  assert.equal(a.firestore,modules["firebase-firestore.js"]);
  assert.ok(Object.isFrozen(a));
  assert.throws(()=>create({importModule:async()=>({}),baseUrl:"https://evil.example/"}),/UNAPPROVED_FIREBASE_SDK_BASE_URL/);
  const bad=create({importModule:async()=>({})});
  await assert.rejects(bad.load(),/MODULE_SHAPE_INVALID/);
  await assert.rejects(bad.load(),/MODULE_SHAPE_INVALID/);
  assert.throws(()=>create({}),/importModule callback required/);
  console.log("Firebase SDK module loader tests passed");
})().catch(error=>{console.error(error);process.exitCode=1;});
