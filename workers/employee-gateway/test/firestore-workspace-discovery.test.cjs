"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createFirestoreWorkspaceDiscovery } = require("../src/firestore-workspace-discovery.cjs");

function snapshot(value) {
  return {
    exists: () => value !== null,
    data: () => value
  };
}

function fakeStore(records, failPath) {
  const calls = [];
  const db = {};
  const doc = (...parts) => parts.slice(1).join("/");
  const getDoc = async reference => {
    calls.push(reference);
    if (reference === failPath) throw new Error("permission-denied");
    return snapshot(Object.prototype.hasOwnProperty.call(records, reference) ? records[reference] : null);
  };
  return { db, doc, getDoc, calls };
}

test("active owner resolves to their own workspace without a link document", async () => {
  const fake = fakeStore({
    "workspaces/owner1/members/owner1": { role: "owner", active: true }
  });
  const discover = createFirestoreWorkspaceDiscovery(fake);
  assert.deepEqual(await discover("owner1"), {
    status: "active", uid: "owner1", workspaceId: "owner1", role: "owner", active: true
  });
  assert.deepEqual(fake.calls, ["workspaces/owner1/members/owner1"]);
});

test("employee resolves only through their own owner-created link and active membership", async () => {
  const fake = fakeStore({
    "workspaceLinks/staff1": {
      employeeUid: "staff1", workspaceId: "owner1", active: true
    },
    "workspaces/owner1/members/staff1": { role: "employee", active: true, email: "private@test" }
  });
  const discover = createFirestoreWorkspaceDiscovery(fake);
  assert.deepEqual(await discover("staff1"), {
    status: "active", uid: "staff1", workspaceId: "owner1", role: "employee", active: true
  });
  assert.deepEqual(fake.calls, [
    "workspaces/staff1/members/staff1",
    "workspaceLinks/staff1",
    "workspaces/owner1/members/staff1"
  ]);
});

test("missing, inactive, malformed, and mismatched links fail closed", async () => {
  const cases = [
    { records: {}, status: "missing-workspace-link" },
    { records: { "workspaceLinks/staff1": { employeeUid: "staff1", workspaceId: "owner1", active: false } }, status: "invalid-workspace-link" },
    { records: { "workspaceLinks/staff1": { employeeUid: "someone-else", workspaceId: "owner1", active: true } }, status: "invalid-workspace-link" },
    { records: { "workspaceLinks/staff1": { employeeUid: "staff1", workspaceId: "owner1/other", active: true } }, status: "invalid-workspace-link" },
    {
      records: {
        "workspaceLinks/staff1": { employeeUid: "staff1", workspaceId: "owner1", active: true },
        "workspaces/owner1/members/staff1": { role: "employee", active: false }
      },
      status: "inactive-membership"
    },
    {
      records: {
        "workspaceLinks/staff1": { employeeUid: "staff1", workspaceId: "owner1", active: true },
        "workspaces/owner1/members/staff1": { role: "owner", active: true }
      },
      status: "invalid-membership"
    }
  ];
  for (const item of cases) {
    const result = await createFirestoreWorkspaceDiscovery(fakeStore(item.records))("staff1");
    assert.equal(result.status, item.status);
    assert.equal(result.active, false);
  }
});

test("read failures fail closed and do not fall back to an untrusted workspace", async () => {
  const fake = fakeStore({}, "workspaces/staff1/members/staff1");
  const result = await createFirestoreWorkspaceDiscovery(fake)("staff1");
  assert.equal(result.status, "workspace-discovery-unavailable");
  assert.equal(result.active, false);
  assert.deepEqual(fake.calls, ["workspaces/staff1/members/staff1"]);
});

test("invalid UID is rejected before any Firestore read", async () => {
  const fake = fakeStore({});
  const result = await createFirestoreWorkspaceDiscovery(fake)("staff1/other");
  assert.equal(result.status, "unauthenticated");
  assert.equal(fake.calls.length, 0);
});
