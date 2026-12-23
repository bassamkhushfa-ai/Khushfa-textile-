import test from "node:test";
import assert from "node:assert/strict";
import { createRoleStorage } from "../src/role-storage-namespace.mjs";

function memoryStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  return {
    values,
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
}

test("owner session retains the installed legacy keys without migrating or copying data", () => {
  const raw = memoryStorage({ "khushfa-sks-v1": '[{"id":"manager-sale"}]' });
  const scoped = createRoleStorage(raw, { uid: "owner_123", ownerUid: "owner_123", role: "owner" });
  assert.equal(scoped.getItem("khushfa-sks-v1"), '[{"id":"manager-sale"}]');
  scoped.setItem("khushfa-sks-v1", "[]");
  assert.equal(raw.getItem("khushfa-sks-v1"), "[]");
  assert.equal(raw.values.size, 1);
});

test("owner can use the complete known legacy application storage key set", () => {
  const raw = memoryStorage();
  const scoped = createRoleStorage(raw, { uid: "owner_123", ownerUid: "owner_123", role: "owner" });
  const keys = [
    "curtain-measure-form-v2", "khushfa-jobs-v1", "khushfa-fab-v1",
    "khushfa-cat-v1", "khushfa-wh-v1", "khushfa-whf-v1",
    "khushfa-inv-v1", "khushfa-invg-v1", "khushfa-wh-trash-v1",
    "khushfa-skm-v1", "khushfa-skg-v1", "khushfa-skv-v1",
    "khushfa-sks-v1", "khushfa-skp-v1", "khushfa-stock-usd-syp-rate",
    "khushfa-printed", "khushfa-lastbackup", "khushfa-sync-meta",
    "khushfa-sync-conflicts"
  ];
  for (const key of keys) {
    scoped.setItem(key, "ok");
    assert.equal(scoped.getItem(key), "ok");
  }
  assert.equal(raw.values.size, keys.length);
});

test("employee session uses only its UID namespace and never falls back to owner legacy keys", () => {
  const raw = memoryStorage({
    "khushfa-sks-v1": '[{"id":"manager-sale","cost":99}]',
    "khushfa:employee:employee_123:khushfa-sks-v1": '[{"id":"employee-sale"}]'
  });
  const scoped = createRoleStorage(raw, { uid: "employee_123", ownerUid: "owner_123", role: "employee" });
  assert.equal(scoped.getItem("khushfa-sks-v1"), '[{"id":"employee-sale"}]');
  scoped.setItem("khushfa-sks-v1", '[{"id":"new-sale"}]');
  assert.equal(raw.getItem("khushfa-sks-v1"), '[{"id":"manager-sale","cost":99}]');
  assert.equal(raw.getItem("khushfa:employee:employee_123:khushfa-sks-v1"), '[{"id":"new-sale"}]');
});

test("employee sessions are isolated from one another", () => {
  const raw = memoryStorage();
  const a = createRoleStorage(raw, { uid: "employee_a", ownerUid: "owner_123", role: "employee" });
  const b = createRoleStorage(raw, { uid: "employee_b", ownerUid: "owner_123", role: "employee" });
  a.setItem("khushfa-sks-v1", "A");
  assert.equal(b.getItem("khushfa-sks-v1"), null);
});

test("rejects forged or inconsistent role identities and invalid roles", () => {
  const raw = memoryStorage();
  assert.throws(() => createRoleStorage(raw, { uid: "employee_123", ownerUid: "owner_123", role: "owner" }), { code: "owner_identity_mismatch" });
  assert.throws(() => createRoleStorage(raw, { uid: "owner_123", ownerUid: "owner_123", role: "employee" }), { code: "employee_identity_mismatch" });
  assert.throws(() => createRoleStorage(raw, { uid: "employee_123", ownerUid: "owner_123", role: "admin" }), { code: "invalid_role" });
});

test("employee cannot address unscoped legacy keys or change the namespace", () => {
  const raw = memoryStorage();
  const scoped = createRoleStorage(raw, { uid: "employee_123", ownerUid: "owner_123", role: "employee" });
  assert.equal(scoped.getItem("../khushfa-sks-v1"), null);
  assert.throws(() => createRoleStorage(raw, { uid: "../owner", ownerUid: "owner_123", role: "employee" }), { code: "invalid_role_identity" });
});

test("owner access is limited to known installed-app keys", () => {
  const raw = memoryStorage();
  const scoped = createRoleStorage(raw, { uid: "owner_123", ownerUid: "owner_123", role: "owner" });
  assert.throws(() => scoped.getItem("khushfa:employee:employee_123:khushfa-sks-v1"), { code: "manager_storage_key_not_allowlisted" });
});
