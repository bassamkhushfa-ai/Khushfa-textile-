import test from "node:test";
import assert from "node:assert/strict";
import { createEmployeeLegacySale } from "../src/employee-legacy-sale.mjs";
import { employeeRequestFingerprint } from "../src/legacy-sale-write.mjs";

const owner = "owner_123";
const workspace = "workspace_123";
const employee = "employee_123";
const opId = "operation_12345678";
const materials = [{
  id: "m1", name: "Fabric A", num: "1", ws: "4", rt: "5", buy: "2.5",
  rolls: [
    { id: "r1", name: "Roll 1", warehouse: "1", open: "20", buy: "2.4" },
    { id: "r2", name: "Roll 2", warehouse: "2", open: "20", buy: "2.3" },
    { id: "r3", name: "Roll 3", warehouse: "3", open: "20", buy: "2.2" }
  ]
}];
const settings = { employeeGatewayEnabled: true, onlineOnly: true, stockRevision: 7, nextInvoiceNumber: 1, usdToSypRate: 150 };
const lease = { ownerUid: owner, enabled: true, ownerDeviceOnline: true, lastSuccessfulSyncAt: 100000, pendingWrites: 0, stockRevision: 7 };
const sale = {
  idempotencyKey: opId, date: "2026-12-23", kind: "ws", customerName: "Cash Customer",
  phone: "", note: "", discount: 0, paid: 1800,
  lines: [
    { itemId: "m1", rollId: "r1", quantity: 1, unitPrice: 600 },
    { itemId: "m1", rollId: "r2", quantity: 1, unitPrice: 600 },
    { itemId: "m1", rollId: "r3", quantity: 1, unitPrice: 600 }
  ]
};
function wrapper(record) { return { u: 1, del: false, d: JSON.stringify(record) }; }
function fakeDb({ setting = settings, ownerLease = lease, member = { role: "employee", active: true }, records = {}, existingOperation = null } = {}) {
  const calls = [];
  const db = {
    calls,
    async runTransaction(work) {
      const writes = [];
      db.writes = writes;
      let writesStarted = false;
      const tx = {
        async get(path) {
          assert.equal(writesStarted, false, "transaction read after first write");
          calls.push(["get", path]);
          if (path === "workspaces/" + workspace + "/members/" + employee) return member ? { exists: true, data: member, updateTime: "member-v1" } : { exists: false };
          if (path === "users/" + owner + "/employeeGateway/settings") return setting ? { exists: true, data: setting, updateTime: "settings-v1" } : { exists: false };
          if (path === "employeeGatewayLeases/" + owner) return ownerLease ? { exists: true, data: ownerLease } : { exists: false };
          if (path === "users/" + owner + "/employeeOperations/" + opId) return existingOperation ? { exists: true, data: existingOperation, updateTime: "op-v1" } : { exists: false };
          return { exists: false };
        },
        async list(parent, collection) {
          assert.equal(writesStarted, false, "transaction query after first write");
          calls.push(["list", parent, collection]);
          return (records[collection] || []).map((record, i) => ({ path: parent + "/" + collection + "/doc" + i, id: "doc" + i, data: wrapper(record), updateTime: "t" + i }));
        },
        create(path, data) { writesStarted = true; calls.push(["create", path, data]); writes.push(["create", path, data]); },
        replace(path, data, updateTime) { writesStarted = true; calls.push(["replace", path, data, updateTime]); writes.push(["replace", path, data]); }
      };
      const result = await work(tx);
      return result;
    }
  };
  return db;
}

test("commits a legacy invoice wrapper, idempotency receipt and stock revision together", async () => {
  const db = fakeDb({ records: { stk: materials, mov: [], sal: [] } });
  const result = await createEmployeeLegacySale({ db, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 });
  assert.equal(result.status, "committed");
  assert.equal(result.invoiceNumber, "1");
  assert.equal(result.total, 1800);
  assert.equal(db.writes.length, 3);
  const saleWrite = db.writes.find(row => row[0] === "create" && row[1].includes("/sal/"));
  const invoice = JSON.parse(saleWrite[2].d);
  assert.equal(invoice.id, "emp_" + opId);
  assert.equal(invoice.no, "1");
  assert.equal(invoice.lines.length, 3);
  assert.equal(invoice.lines[2].c, "2.2");
  assert.equal("c" in result, false);
  const settingsWrite = db.writes.find(row => row[0] === "replace");
  assert.equal(settingsWrite[2].stockRevision, 8);
  assert.equal(settingsWrite[2].nextInvoiceNumber, 2);
});

test("returns prior safe receipt for an identical retry without writing again", async () => {
  const receipt = { operationId: opId, saleId: "emp_" + opId, invoiceNumber: "9", total: 1800, paid: 1800, remaining: 0, status: "committed" };
  const hash = await employeeRequestFingerprint(sale);
  const db = fakeDb({ existingOperation: { actorUid: employee, payloadHash: hash, safeReceipt: receipt } });
  const result = await createEmployeeLegacySale({ db, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 });
  assert.deepEqual(result, receipt);
  assert.equal(db.writes.length, 0);
});

test("rejects reuse of operation id with a different payload", async () => {
  const db = fakeDb({ existingOperation: { actorUid: employee, payloadHash: "different", safeReceipt: {} } });
  await assert.rejects(() => createEmployeeLegacySale({ db, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 }), { code: "idempotency_key_reused" });
});

test("fails closed when the owner device is offline or sync lease is stale", async () => {
  const offlineDb = fakeDb({ ownerLease: { ...lease, ownerDeviceOnline: false }, records: { stk: materials, mov: [], sal: [] } });
  await assert.rejects(() => createEmployeeLegacySale({ db: offlineDb, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 }), { code: "manager_device_offline" });
  const staleDb = fakeDb({ ownerLease: { ...lease, lastSuccessfulSyncAt: 1 }, records: { stk: materials, mov: [], sal: [] } });
  await assert.rejects(() => createEmployeeLegacySale({ db: staleDb, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 }), { code: "manager_sync_lease_expired" });
  assert.equal(offlineDb.writes.length, 0);
  assert.equal(staleDb.writes.length, 0);
});

test("rejects non-integer or coerced authoritative transaction settings", async () => {
  const invalidCases = [
    [{ ...settings, stockRevision: "7" }, "stock_revision_missing"],
    [{ ...settings, stockRevision: 7.5 }, "stock_revision_missing"],
    [{ ...settings, stockRevision: Number.MAX_SAFE_INTEGER + 1 }, "stock_revision_missing"],
    [{ ...settings, nextInvoiceNumber: "1" }, "invoice_counter_missing"],
    [{ ...settings, nextInvoiceNumber: 1.5 }, "invoice_counter_missing"],
    [{ ...settings, usdToSypRate: "150" }, "workspace_exchange_rate_missing"]
  ];
  for (const [setting, code] of invalidCases) {
    const db = fakeDb({ setting, records: { stk: materials, mov: [], sal: [] } });
    await assert.rejects(() => createEmployeeLegacySale({ db, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 }), { code });
    assert.equal(db.writes.length, 0);
  }
});

test("fails closed when the shared invoice counter is missing or exhausted", async () => {
  for (const nextInvoiceNumber of [undefined, 0, -1, "bad", Number.MAX_SAFE_INTEGER]) {
    const setting = { ...settings };
    if (nextInvoiceNumber === undefined) delete setting.nextInvoiceNumber;
    else setting.nextInvoiceNumber = nextInvoiceNumber;
    const db = fakeDb({ setting, records: { stk: materials, mov: [], sal: [] } });
    await assert.rejects(() => createEmployeeLegacySale({ db, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 }), { code: "invoice_counter_missing" });
    assert.equal(db.writes.length, 0);
  }
});

test("rejects inactive employees and insufficient stock without writes", async () => {
  const inactiveDb = fakeDb({ member: { role: "employee", active: false }, records: { stk: materials, mov: [], sal: [] } });
  await assert.rejects(() => createEmployeeLegacySale({ db: inactiveDb, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 }), { code: "employee_inactive" });
  const emptyMaterials = materials.map(m => ({ ...m, rolls: m.rolls.map(r => ({ ...r, open: "0" })) }));
  const emptyDb = fakeDb({ records: { stk: emptyMaterials, mov: [], sal: [] } });
  await assert.rejects(() => createEmployeeLegacySale({ db: emptyDb, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 }), { code: "insufficient_stock" });
  assert.equal(inactiveDb.writes.length, 0);
  assert.equal(emptyDb.writes.length, 0);
});

test("rejects malformed active legacy records instead of silently calculating partial stock", async () => {
  const db = fakeDb({ records: { stk: [null], mov: [], sal: [] } });
  await assert.rejects(() => createEmployeeLegacySale({ db, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 }), { code: "legacy_record_corrupt" });
  assert.equal(db.writes.length, 0);
});

test("uses and advances the shared invoice counter after its initial migration", async () => {
  const db = fakeDb({ setting: { ...settings, nextInvoiceNumber: 22 }, records: { stk: materials, mov: [], sal: [] } });
  const result = await createEmployeeLegacySale({ db, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale: { ...sale, idempotencyKey: "operation_counter_123" }, now: 120000 });
  assert.equal(result.invoiceNumber, "22");
  const settingsWrite = db.writes.find(row => row[0] === "replace");
  assert.equal(settingsWrite[2].nextInvoiceNumber, 23);
});

test("does not trust lease flags stored in owner-writable settings", async () => {
  const spoofed = { ...settings, ownerDeviceOnline: true, lastSuccessfulSyncAt: 120000, pendingWrites: 0 };
  const db = fakeDb({ setting: spoofed, ownerLease: null, records: { stk: materials, mov: [], sal: [] } });
  await assert.rejects(() => createEmployeeLegacySale({ db, ownerUid: owner, workspaceId: workspace, actorUid: employee, sale, now: 120000 }), { code: "manager_sync_lease_unavailable" });
  assert.equal(db.writes.length, 0);
});
