"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createFirestoreMembershipReader,
  createFirestoreWorkspaceSessionResolver
} = require("../src/firestore-workspace-membership.cjs");

function fakeFirestore(snapshot) {
  const db = { marker: "db" };
  const calls = [];
  const doc = (...parts) => {
    calls.push(parts);
    return { path: parts.slice(1).join("/") };
  };
  const getDoc = async reference => {
    assert.equal(reference.path, "workspaces/owner-1/members/staff-1");
    return snapshot;
  };
  return { db, doc, getDoc, calls };
}

test("reads only the authenticated user's exact workspace membership path", async () => {
  const fake = fakeFirestore({
    exists: () => true,
    data: () => ({ role: "employee", active: true, email: "private@example.test", secret: "x" })
  });
  const reader = createFirestoreMembershipReader(fake);
  const membership = await reader("owner-1", "staff-1");
  assert.deepEqual(fake.calls, [[fake.db, "workspaces", "owner-1", "members", "staff-1"]]);
  assert.deepEqual(membership, { role: "employee", active: true });
  assert.equal("email" in membership, false);
  assert.equal("secret" in membership, false);
});

test("missing membership returns null", async () => {
  const fake = fakeFirestore({ exists: () => false, data: () => { throw new Error("must not read"); } });
  assert.equal(await createFirestoreMembershipReader(fake)("owner-1", "staff-1"), null);
});

test("invalid path segments and missing SDK dependencies are rejected", async () => {
  assert.throws(() => createFirestoreMembershipReader({}), /not_configured/);
  const fake = fakeFirestore({ exists: () => false, data: () => null });
  const reader = createFirestoreMembershipReader(fake);
  await assert.rejects(reader("owner-1/malicious", "staff-1"), /invalid_workspace_id/);
  await assert.rejects(reader("owner-1", "staff/other"), /invalid_uid/);
  assert.equal(fake.calls.length, 0);
});

test("session resolver grants only the capabilities of the fetched active role", async () => {
  const fake = fakeFirestore({
    exists: () => true,
    data: () => ({ role: "employee", active: true })
  });
  const resolve = createFirestoreWorkspaceSessionResolver(fake);
  const session = await resolve("staff-1", "owner-1");
  assert.equal(session.status, "active");
  assert.equal(session.role, "employee");
});

test("Firestore read errors fail closed through the workspace session resolver", async () => {
  const resolve = createFirestoreWorkspaceSessionResolver({
    db: {},
    doc: (...parts) => parts,
    getDoc: async () => { throw new Error("permission-denied"); }
  });
  const session = await resolve("staff-1", "owner-1");
  assert.equal(session.status, "membership-unavailable");
  assert.equal(session.active, false);
});
