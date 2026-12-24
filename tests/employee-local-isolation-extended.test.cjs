const assert = require("node:assert/strict");
const I = require("../js/employee-local-isolation.js").KHLocalIsolation;
assert.ok(I);

const authorized = (uid, storeId, role) => ({authorized:true,uid,storeId,role});
assert.throws(() => I.scope({authorized:false,uid:"u",storeId:"s",role:"employee"}), /session-not-authorized/);
assert.throws(() => I.scope(authorized("","s","manager")), /invalid-uid/);
assert.throws(() => I.scope(authorized("u","","manager")), /invalid-store-id/);
assert.throws(() => I.scope(authorized("u","s","owner")), /invalid-role/);

// UID, role, and store are all part of the namespace. No two identities share a cache.
const managerScope = I.scope(authorized("owner-1","store-1","manager"));
const employeeScope = I.scope(authorized("staff-1","store-1","employee"));
const secondEmployeeScope = I.scope(authorized("staff-2","store-1","employee"));
const otherStoreScope = I.scope(authorized("staff-1","store-2","employee"));
assert.notEqual(managerScope,employeeScope);
assert.notEqual(employeeScope,secondEmployeeScope);
assert.notEqual(employeeScope,otherStoreScope);

assert.equal(I.mayReadLegacy(authorized("owner-1","owner-1","manager") && {
  ...authorized("owner-1","owner-1","manager"), legacyOwnerUid:"owner-1"
}),true);
assert.equal(I.mayReadLegacy({...authorized("staff-1","owner-1","employee"),legacyOwnerUid:"owner-1"}),false);
assert.equal(I.mayReadLegacy({...authorized("other","owner-1","manager"),legacyOwnerUid:"owner-1"}),false);
assert.equal(I.mayReadLegacy({...authorized("owner-1","owner-1","manager"),legacyOwnerUid:"owner-1",authorized:false}),false);

const data = new Map([
  ["khushfa-sal-v1", JSON.stringify([{id:"legacy-sale",profit:"100"}])]
]);
const storage = {
  getItem:key => data.has(key) ? data.get(key) : null,
  setItem:(key,value) => data.set(key,value),
  removeItem:key => data.delete(key)
};
const manager = I.createStore(storage,authorized("owner-1","owner-1","manager"));
const employee = I.createStore(storage,authorized("staff-1","owner-1","employee"));
assert.equal(employee.get("sales"),null,"employee must not fall back to unscoped legacy keys");
employee.set("sales","employee-operational-data");
assert.equal(manager.get("sales"),null,"employee write must not overwrite manager namespace");
assert.equal(employee.get("sales"),"employee-operational-data");
assert.equal(data.get("khushfa-sal-v1"),JSON.stringify([{id:"legacy-sale",profit:"100"}]),"legacy source remains byte-for-byte unchanged");
employee.remove("sales");
assert.equal(employee.get("sales"),null);
assert.throws(() => employee.clearScope("all"), /explicit-key-list-required/);
employee.set("one","1");
employee.set("two","2");
employee.clearScope(["one"]);
assert.equal(employee.get("one"),null);
assert.equal(employee.get("two"),"2","explicit clear must not remove unlisted keys");

const missingRemove = I.createStore({getItem(){return null;},setItem(){}},authorized("u","s","employee"));
assert.throws(() => missingRemove.remove("x"), /storage-required/);
console.log("employee local isolation extended tests: PASS");
