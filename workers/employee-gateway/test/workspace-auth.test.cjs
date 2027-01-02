"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveWorkspaceSession, canAccess } = require("../src/workspace-auth.cjs");

test("unauthenticated and incomplete configuration fail closed", async () => {
  assert.equal(resolveWorkspaceSession({}).status, "unauthenticated");
  const result = await resolveWorkspaceSession({ uid: "u1", workspaceId: "ws1" });
  assert.equal(result.status, "configuration-error");
  assert.equal(canAccess(result, "app"), false);
});

test("active membership resolves only the minimum trusted session fields", async () => {
  const result = await resolveWorkspaceSession({
    uid: "staff-1",
    workspaceId: "owner-1",
    getMembership: async (workspaceId, uid) => {
      assert.equal(workspaceId, "owner-1");
      assert.equal(uid, "staff-1");
      return { role: "employee", active: true, email: "staff@example.test", arbitrarySecret: "never expose" };
    }
  });
  assert.deepEqual(result, {
    status: "active", uid: "staff-1", workspaceId: "owner-1",
    role: "employee", active: true
  });
  assert.equal("arbitrarySecret" in result, false);
  assert.equal(canAccess(result, "app"), true);
  assert.equal(canAccess(result, "employee-sale-request"), true);
  assert.equal(canAccess(result, "financial-data"), false);
  assert.equal(canAccess(result, "employee-management"), false);
  assert.equal(canAccess(result, "stock-audit"), false);
});

test("owner membership alone grants owner capabilities", async () => {
  const result = await resolveWorkspaceSession({
    uid: "owner-1", workspaceId: "owner-1",
    getMembership: async () => ({ role: "owner", active: true })
  });
  assert.equal(canAccess(result, "financial-data"), true);
  assert.equal(canAccess(result, "employee-management"), true);
  assert.equal(canAccess(result, "stock-audit"), true);
  assert.equal(canAccess(result, "approve-sale-request"), true);
  assert.equal(canAccess(result, "employee-sale-request"), false);
});

test("missing, disabled, and malformed memberships fail closed", async () => {
  for (const membership of [null, { role: "employee", active: false }, { role: "admin", active: true }]) {
    const result = await resolveWorkspaceSession({
      uid: "u1", workspaceId: "ws1", getMembership: async () => membership
    });
    assert.notEqual(result.status, "active");
    assert.equal(canAccess(result, "app"), false);
    assert.equal(canAccess(result, "financial-data"), false);
  }
});

test("membership read failures fail closed without leaking the error", async () => {
  const result = await resolveWorkspaceSession({
    uid: "u1", workspaceId: "ws1",
    getMembership: async () => { throw new Error("permission-denied"); }
  });
  assert.equal(result.status, "membership-unavailable");
  assert.equal(canAccess(result, "app"), false);
});

test("unknown capabilities are denied", async () => {
  const result = await resolveWorkspaceSession({
    uid: "owner-1", workspaceId: "owner-1",
    getMembership: async () => ({ role: "owner", active: true })
  });
  assert.equal(canAccess(result, "future-capability"), false);
});
