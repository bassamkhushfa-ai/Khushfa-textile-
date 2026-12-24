const assert = require("node:assert/strict");
require("../js/employee-local-isolation.js");
const I = globalThis.KHLocalIsolation;
assert.ok(I);

assert.equal(I.mayReadLegacy({
  authorized:true, role:"manager", uid:"owner-1", legacyOwnerUid:"owner-1"
}), true);
assert.equal(I.mayReadLegacy({
  authorized:true, role:"employee", uid:"staff-1", legacyOwnerUid:"owner-1"
}), false);
assert.equal(I.mayReadLegacy({
  authorized:true, role:"manager", uid:"other-1", legacyOwnerUid:"owner-1"
}), false);
assert.equal(I.mayReadLegacy({
  authorized:false, role:"manager", uid:"owner-1", legacyOwnerUid:"owner-1"
}), false);
assert.throws(() => I.scope({authorized:false,uid:"u",storeId:"s",role:"employee"}));

const data = new Map([
  ["khushfa-sks-v1", JSON.stringify([{id:"legacy-sale",profit:"100"}])]
]);
const storage = {
  getItem:key => data.has(key) ? data.get(key) : null,
  setItem:(key,value) => data.set(key,value),
  removeItem:key => data.delete(key)
};
const manager = I.createStore(storage,{authorized:true,uid:"owner-1",storeId:"owner-1",role:"manager"});
const employee = I.createStore(storage,{authorized:true,uid:"staff-1",storeId:"owner-1",role:"employee"});
assert.notEqual(manager.key("sales"),employee.key("sales"));
assert.equal(employee.get("sales"),null,"employee scope never falls back to legacy sale key");
employee.set("sales","operational-only");
assert.equal(manager.get("sales"),null,"employee writes cannot overwrite manager local cache");
assert.equal(data.get("khushfa-sks-v1"),JSON.stringify([{id:"legacy-sale",profit:"100"}]),"legacy source remains untouched");
assert.equal(employee.get("sales"),"operational-only");
employee.clearScope(["sales"]);
assert.equal(employee.get("sales"),null);
assert.throws(() => employee.clearScope("all"),"bulk clear without explicit key list is forbidden");
console.log("employee local isolation tests: PASS");
