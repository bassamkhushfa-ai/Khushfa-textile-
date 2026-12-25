const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("js/auth-first-bootstrap.js", "utf8");
const sandbox = {};
vm.runInNewContext(source, sandbox);
const create = sandbox.KHAuthFirstBootstrap.create;

(async function(){
  let authListener, loaded=[],stopped=0,states=[];
  const app=create({
    subscribeAuth(fn){authListener=fn;return ()=>{authListener=null;};},
    async resolveMembership(user){return {active:true,storeId:"store-owner-uid",role:user.uid==="boss"?"manager":"employee"};},
    async loadRuntime(session){loaded.push(session);},
    stopRuntime(){stopped++;},
    onState(s){states.push(s.status);}
  });
  app.start();
  assert.equal(loaded.length,0,"runtime must not load before auth callback");
  authListener({uid:"staff",emailVerified:false});
  await new Promise(r=>setImmediate(r));
  assert.equal(app.status().status,"email-unverified");
  assert.equal(loaded.length,0,"unverified account must not load runtime");

  authListener({uid:"staff",email:"staff@example.com",emailVerified:true});
  await new Promise(r=>setImmediate(r));
  assert.equal(app.status().status,"ready");
  assert.deepEqual(JSON.parse(JSON.stringify(loaded[0])),{uid:"staff",email:"staff@example.com",storeId:"store-owner-uid",role:"employee",emailVerified:true,membershipActive:true});

  authListener(null);
  await new Promise(r=>setImmediate(r));
  assert.equal(app.status().status,"signed-out");
  assert.equal(stopped,1,"signout must stop runtime");

  const denied=create({
    subscribeAuth(fn){authListener=fn;return ()=>{};},
    async resolveMembership(){return {active:false,storeId:"store-owner-uid",role:"employee"};},
    async loadRuntime(){throw new Error("must not load");},
    stopRuntime(){},
    onState(){}
  });
  denied.start();
  authListener({uid:"staff",emailVerified:true});
  await new Promise(r=>setImmediate(r));
  assert.equal(denied.status().status,"access-denied");

  app.stop();
  assert.equal(app.status().status,"stopped");
  console.log("Auth-first bootstrap tests passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
