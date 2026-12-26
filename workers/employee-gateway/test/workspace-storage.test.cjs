"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  LEGACY_APP_KEYS,
  createWorkspaceStorage,
  validSession
} = require("../src/workspace-storage.cjs");

function memoryStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  return {
    get length() { return values.size; },
    key(i) { return Array.from(values.keys())[i] ?? null; },
    getItem(k) { return values.has(String(k)) ? values.get(String(k)) : null; },
    setItem(k, v) { values.set(String(k), String(v)); },
    removeItem(k) { values.delete(String(k)); },
    dump() { return Object.fromEntries(values); }
  };
}

test("rejects missing, malformed, and mismatched owner sessions", () => {
  assert.equal(validSession(null), false);
  assert.equal(validSession({ uid: "u", workspaceId: "w", role: "owner" }), false);
  assert.equal(validSession({ uid: "u", workspaceId: "w", role: "employee" }), true);
  assert.throws(() => createWorkspaceStorage({ storage: memoryStorage(), session: null }),
    /verified_workspace_session_and_storage_required/);
});

test("owner imports only allow-listed legacy keys into a private namespace", () => {
  const storage = memoryStorage({
    "khushfa-jobs-v1": "owner-jobs",
    "khushfa-sync-meta": "owner-meta",
    "unrelated-app-key": "untouched"
  });
  const scoped = createWorkspaceStorage({
    storage, session: { uid: "owner-1", workspaceId: "owner-1", role: "owner" }
  });
  assert.equal(scoped.getItem("khushfa-jobs-v1"), "owner-jobs");
  assert.equal(scoped.getItem("khushfa-sync-meta"), "owner-meta");
  assert.equal(scoped.getItem("unrelated-app-key"), null);
  assert.equal(storage.getItem("khushfa-jobs-v1"), "owner-jobs");
  assert.equal(storage.getItem("unrelated-app-key"), "untouched");
  assert.ok(LEGACY_APP_KEYS.includes("khushfa-jobs-v1"));
});

test("employee cannot read or migrate manager legacy data on a shared device", () => {
  const storage = memoryStorage({
    "khushfa-jobs-v1": "manager-private",
    "khushfa-sks-v1": "manager-sales"
  });
  const employee = createWorkspaceStorage({
    storage, session: { uid: "employee-9", workspaceId: "owner-1", role: "employee" }
  });
  assert.equal(employee.getItem("khushfa-jobs-v1"), null);
  assert.equal(employee.getItem("khushfa-sks-v1"), null);
  employee.setItem("khushfa-jobs-v1", "employee-only");
  assert.equal(employee.getItem("khushfa-jobs-v1"), "employee-only");
  assert.equal(storage.getItem("khushfa-jobs-v1"), "manager-private");
});

test("different authenticated users receive separate namespaces", () => {
  const storage = memoryStorage();
  const owner = createWorkspaceStorage({
    storage, session: { uid: "owner-1", workspaceId: "owner-1", role: "owner" }
  });
  const employee = createWorkspaceStorage({
    storage, session: { uid: "employee-9", workspaceId: "owner-1", role: "employee" }
  });
  owner.setItem("draft", "owner");
  employee.setItem("draft", "employee");
  assert.equal(owner.getItem("draft"), "owner");
  assert.equal(employee.getItem("draft"), "employee");
});

test("clear and key enumeration affect only the active user's namespace", () => {
  const storage = memoryStorage({ "outside": "keep" });
  const a = createWorkspaceStorage({
    storage, session: { uid: "a", workspaceId: "a", role: "owner" }
  });
  const b = createWorkspaceStorage({
    storage, session: { uid: "b", workspaceId: "a", role: "employee" }
  });
  a.setItem("one", "1"); a.setItem("two", "2"); b.setItem("one", "x");
  assert.equal(a.length, 3); // two values plus the one-time migration marker
  const names = Array.from({ length: a.length }, (_, i) => a.key(i));
  assert.ok(names.includes("one") && names.includes("two"));
  a.clear();
  assert.equal(a.getItem("one"), null);
  assert.equal(b.getItem("one"), "x");
  assert.equal(storage.getItem("outside"), "keep");
});
