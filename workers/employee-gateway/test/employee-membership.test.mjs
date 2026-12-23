import test from "node:test";
import assert from "node:assert/strict";
import { setEmployeeMembership } from "../src/employee-membership.mjs";

function fakeDb(initial = null) {
  const state = { exists: !!initial, data: initial, updateTime: initial ? "version-1" : null };
  const writes = [];
  const db = { async runTransaction(work) {
    return work({
      async get(path) { assert.equal(path, "workspaces/workspace_123/members/employee_123"); return { ...state }; },
      create(path, data) { writes.push({ type: "create", path, data }); },
      replace(path, data, updateTime) { writes.push({ type: "replace", path, data, updateTime }); }
    });
  }};
  return { db, writes, state };
}
const common = { ownerUid: "owner_123", actorUid: "owner_123", workspaceId: "workspace_123", employeeUid: "employee_123", now: 123456 };

test("owner can provision a fixed employee role without client-supplied privileges", async () => {
  const { db, writes } = fakeDb();
  const result = await setEmployeeMembership({ db, ...common, active: true });
  assert.deepEqual(result, { uid: "employee_123", role: "employee", active: true });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].type, "create");
  assert.deepEqual(writes[0].data, { uid: "employee_123", role: "employee", active: true, createdAt: 123456, updatedAt: 123456 });
});

test("owner can deactivate an existing employee with an update-time precondition", async () => {
  const { db, writes } = fakeDb({ uid: "employee_123", role: "employee", active: true, createdAt: 10 });
  const result = await setEmployeeMembership({ db, ...common, active: false, now: 123500 });
  assert.equal(result.active, false);
  assert.equal(writes[0].type, "replace");
  assert.equal(writes[0].updateTime, "version-1");
  assert.equal(writes[0].data.role, "employee");
  assert.equal(writes[0].data.active, false);
  assert.equal(writes[0].data.createdAt, 10);
});

test("non-owner, owner UID, missing employee, and invalid status are rejected", async () => {
  const { db } = fakeDb();
  await assert.rejects(() => setEmployeeMembership({ db, ...common, actorUid: "employee_123", active: true }), { code: "manager_owner_required" });
  await assert.rejects(() => setEmployeeMembership({ db, ...common, employeeUid: "owner_123", active: true }), { code: "cannot_change_owner_membership" });
  await assert.rejects(() => setEmployeeMembership({ db, ...common, active: false }), { code: "employee_not_found" });
  await assert.rejects(() => setEmployeeMembership({ db, ...common, active: 1 }), { code: "invalid_employee_status" });
});

test("does not overwrite a non-employee workspace role", async () => {
  const { db, writes } = fakeDb({ uid: "employee_123", role: "admin", active: true });
  await assert.rejects(() => setEmployeeMembership({ db, ...common, active: false }), { code: "membership_role_conflict" });
  assert.equal(writes.length, 0);
});
