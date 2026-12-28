"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"../../..");
const startup=fs.readFileSync(path.join(root,"js/secure-startup.js"),"utf8");
const app=fs.readFileSync(path.join(root,"js/manager-app.js"),"utf8");
const U=require(path.join(root,"js/measurement-utils.js"));
test("owner manager starts in a new namespace and skips all legacy data migration",()=>{
 const a=startup.indexOf("async function startOwnerApp"),b=startup.indexOf("async function startEmployeeApp",a),body=startup.slice(a,b);
 assert.ok(body.includes("installFreshOwnerStorage(uid)"));
 assert.ok(body.includes('"js/measurement-utils.js"')&&body.includes('"js/manager-app.js"'));
 const freshBranch=body.slice(body.indexOf("} else {"));
 assert.ok(!freshBranch.includes("prepareWorkspaceDatabases(uid)")&&!freshBranch.includes("installOwnerStorage(uid)"));
 assert.ok(startup.includes("khushfa:workspace-storage:v2:"));
});
test("manager interface invokes the shared curtain and roller algorithms",()=>{
 ["curtainFabric","curtainWindowCost","curtainRoomPrice","rollerFabric","rollerValue","rollerTotal"].forEach(x=>assert.ok(app.includes("U."+x)));
 assert.ok(app.includes("الستائر القماشية")&&app.includes("ستائر الرول"));
});
test("fresh calculator examples match the established algorithms",()=>{
 const f=U.curtainFabric(200,2);assert.equal(f,4);
 const c=U.curtainRoomPrice({fab:10,tail:2,inst:5,chf:0,vel:0,lin:0,ltail:0,ring:0,bases:0,basev:0},
 [{w:"200",velvet:false,lining:false,rl1:"2.5",rp1:"3"}],
 [{fabric:f,hasRings:false,rings:0,layers:1,liningDefault:f}]);
 assert.equal(c.total,60.5);
 assert.equal(U.rollerFabric([{width:100,height:100},{width:80,height:120}]),4);
 assert.equal(U.rollerTotal(4,8,3),35);
});
