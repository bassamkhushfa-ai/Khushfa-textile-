import test from "node:test";
import assert from "node:assert/strict";
import { readEmployeeCatalog } from "../src/employee-catalog.mjs";

const owner = "owner_123", workspace = "workspace_123", employee = "employee_123";
const settings = { employeeGatewayEnabled: true, onlineOnly: true, stockRevision: 7 };
const lease = { ownerUid: owner, enabled: true, ownerDeviceOnline: true, lastSuccessfulSyncAt: 100000, pendingWrites: 0, stockRevision: 7 };
const materials = [{ id: "m1", name: "Fabric A", num: "1", ws: "4", rt: "5", buy: "2.5", rolls: [
  { id: "r1", name: "Roll 1", warehouse: "1", open: "20", buy: "2.4" },
  { id: "r2", name: "Roll 2", warehouse: "2", open: "10", buy: "2.3" }
]}];
function wrap(record) { return { u: 1, del: false, d: JSON.stringify(record) }; }
function fakeDb({ member = { role: "employee", active: true }, setting = settings, ownerLease = lease, records = { stk: materials, mov: [], sal: [] } } = {}) {
  return { async runTransaction(work) {
    return work({
      async get(path) {
        if (path === "workspaces/" + workspace + "/members/" + employee) return member ? { exists: true, data: member } : { exists: false };
        if (path === "users/" + owner + "/employeeGateway/settings") return setting ? { exists: true, data: setting } : { exists: false };
        if (path === "employeeGatewayLeases/" + owner) return ownerLease ? { exists: true, data: ownerLease } : { exists: false };
        return { exists: false };
      },
      async list(parent, collection) { return (records[collection] || []).map((record, i) => ({ path: parent + "/" + collection + "/d" + i, data: wrap(record) })); }
    });
  }};
}

test("returns only sale-safe item and roll fields with projected available quantities", async () => {
  const result = await readEmployeeCatalog({ db: fakeDb(), ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000 });
  assert.equal(result.stockRevision, 7);
  assert.deepEqual(result.items[0], {
    id: "m1", name: "Fabric A", num: "1", ws: "4", rt: "5", quantity: 30,
    rolls: [
      { rollId: "r1", warehouse: "1", name: "Roll 1", quantity: 20 },
      { rollId: "r2", warehouse: "2", name: "Roll 2", quantity: 10 }
    ]
  });
  const serialized = JSON.stringify(result).toLowerCase();
  for (const forbidden of ["buy", "cost", "profit", "supplier", "purchaseprice"]) assert.equal(serialized.includes(forbidden), false);
});

test("rejects inactive members and manager identities", async () => {
  await assert.rejects(() => readEmployeeCatalog({ db: fakeDb({ member: { role: "employee", active: false } }), ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000 }), { code: "employee_inactive" });
  await assert.rejects(() => readEmployeeCatalog({ db: fakeDb({ member: { role: "manager", active: true } }), ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000 }), { code: "employee_inactive" });
});

test("rejects string, fractional and unsafe stock revision values", async () => {
  for (const stockRevision of ["7", 7.5, Number.MAX_SAFE_INTEGER + 1, -1]) {
    await assert.rejects(() => readEmployeeCatalog({
      db: fakeDb({ setting: { ...settings, stockRevision } }),
      ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000
    }), { code: "stock_revision_missing" });
  }
});

test("fails closed when the authoritative stock revision is missing or invalid", async () => {
  await assert.rejects(() => readEmployeeCatalog({ db: fakeDb({ setting: { ...settings, stockRevision: "invalid" } }), ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000 }), { code: "stock_revision_missing" });
  await assert.rejects(() => readEmployeeCatalog({ db: fakeDb({ setting: { ...settings, stockRevision: -1 } }), ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000 }), { code: "stock_revision_missing" });
});

test("fails closed when owner device is offline or sync lease is stale", async () => {
  await assert.rejects(() => readEmployeeCatalog({ db: fakeDb({ ownerLease: { ...lease, ownerDeviceOnline: false } }), ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000 }), { code: "manager_device_offline" });
  await assert.rejects(() => readEmployeeCatalog({ db: fakeDb({ ownerLease: { ...lease, lastSuccessfulSyncAt: 1 } }), ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000 }), { code: "manager_sync_lease_expired" });
});

test("ignores client-writable lease flags in owner settings and requires server-only lease document", async () => {
  const spoofed = { ...settings, ownerDeviceOnline: true, lastSuccessfulSyncAt: 120000, pendingWrites: 0 };
  await assert.rejects(() => readEmployeeCatalog({ db: fakeDb({ setting: spoofed, ownerLease: null }), ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000 }), { code: "manager_sync_lease_unavailable" });
  await assert.rejects(() => readEmployeeCatalog({ db: fakeDb({ ownerLease: { ...lease, ownerUid: "another_owner" } }), ownerUid: owner, workspaceId: workspace, actorUid: employee, now: 120000 }), { code: "manager_sync_lease_unavailable" });
});
