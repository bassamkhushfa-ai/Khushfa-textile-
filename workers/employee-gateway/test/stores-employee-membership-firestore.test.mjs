import test from "node:test";
import assert from "node:assert/strict";
import { createStoresEmployeeMembershipService } from "../src/stores-employee-membership-firestore.mjs";

const session = {
  uid: "manager-1", email: "manager@example.test", emailVerified: true,
  role: "manager", storeId: "store-1"
};
function harness(seed = []) {
  const docs = new Map(seed.map(item => [item.uid, item]));
  const writes = [];
  const api = {
    collection: (_db, ...parts) => ({ path: parts.join("/") }),
    where: (field, op, value) => ({ field, op, value }),
    query: (collection, filter) => ({ path: collection.path, filter }),
    getDocs: async query => ({
      docs: [...docs.values()].filter(d => d[query.filter.field] === query.filter.value)
        .map(data => ({ id: data.uid, data: () => data }))
    }),
    doc: (_db, ...parts) => ({ path: parts.join("/") }),
    serverTimestamp: () => "SERVER_TIME",
    updateDoc: async (ref, value) => { writes.push({ path: ref.path, value }); }
  };
  return { api, docs, writes };
}
test("manager lists only valid employee membership fields, sorted by email", async () => {
  const h = harness([
    { uid: "e2", email: "z@example.test", role: "employee", active: false, createdAt: 2, private: "x" },
    { uid: "e1", email: "a@example.test", role: "employee", active: true, createdAt: 1 },
    { uid: "manager-1", email: "manager@example.test", role: "manager", active: true }
  ]);
  const result = await createStoresEmployeeMembershipService(h.api, {}, session).listEmployees();
  assert.deepEqual(result.map(x => x.uid), ["e1", "e2"]);
  assert.equal("private" in result[1], false);
});
test("manager can activate or deactivate employee using only allowed fields", async () => {
  const h = harness();
  const service = createStoresEmployeeMembershipService(h.api, {}, session);
  assert.deepEqual(await service.setEmployeeActive({ uid: "employee-1", active: false }),
    { uid: "employee-1", active: false });
  assert.deepEqual(h.writes, [{
    path: "stores/store-1/members/employee-1",
    value: { active: false, updatedAt: "SERVER_TIME" }
  }]);
});
test("rejects manager self-change, malformed state, and non-manager sessions", async () => {
  const h = harness();
  const service = createStoresEmployeeMembershipService(h.api, {}, session);
  await assert.rejects(() => service.setEmployeeActive({ uid: session.uid, active: false }),
    /cannot_change_manager_membership/);
  await assert.rejects(() => service.setEmployeeActive({ uid: "employee-1", active: 1 }),
    /invalid_employee_active_state/);
  assert.throws(() => createStoresEmployeeMembershipService(h.api, {}, { ...session, role: "employee" }),
    /verified_active_store_manager_required/);
  assert.equal(h.writes.length, 0);
});
