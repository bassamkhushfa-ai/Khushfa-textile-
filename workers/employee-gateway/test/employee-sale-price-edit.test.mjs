import test from "node:test";
import assert from "node:assert/strict";
import { editEmployeeSalePrices } from "../src/employee-sale-price-edit.mjs";

const owner = "owner_123", workspace = "workspace_123", employee = "employee_123";
const operationId = "price_edit_operation_1";
const saleId = "sale_record_123";
const settings = { employeeGatewayEnabled: true, onlineOnly: true, stockRevision: 7 };
const lease = { ownerUid: owner, enabled: true, ownerDeviceOnline: true, lastSuccessfulSyncAt: 100000, pendingWrites: 0, stockRevision: 7 };
const original = {
  id: saleId, no: "14", d: "2026-12-23", cust: "Customer", kind: "ws",
  accountFxRate: "150", paid: "0", disc: "0", note: "keep me",
  lines: [
    { mid: "m1", rid: "r1", name: "Fabric A", q: "2", p: "1500", c: "700" },
    { mid: "m2", rid: "r2", name: "Fabric B", q: "1", p: "900", c: "400" }
  ]
};
function fakeDb({ member = { role: "employee", active: true }, setting = settings, ownerLease = lease, sale = original, prior = null } = {}) {
  const calls = [], writes = [];
  return {
    calls, writes,
    async runTransaction(work) {
      let writing = false;
      const tx = {
        async get(path) {
          assert.equal(writing, false, "read after write");
          calls.push(["get", path]);
          if (path === "workspaces/" + workspace + "/members/" + employee) return member ? { exists: true, data: member, updateTime: "member-v1" } : { exists: false };
          if (path === "users/" + owner + "/employeeOperations/" + operationId) return prior ? { exists: true, data: prior } : { exists: false };
          if (path === "users/" + owner + "/employeeGateway/settings") return setting ? { exists: true, data: setting, updateTime: "settings-v1" } : { exists: false };
          if (path === "employeeGatewayLeases/" + owner) return ownerLease ? { exists: true, data: ownerLease } : { exists: false };
          if (path === "users/" + owner + "/sal/" + saleId) return sale ? { exists: true, data: { u: 1, del: false, d: JSON.stringify(sale) }, updateTime: "sale-v1" } : { exists: false };
          return { exists: false };
        },
        replace(path, data, updateTime) { writing = true; writes.push(["replace", path, data, updateTime]); },
        create(path, data) { writing = true; writes.push(["create", path, data]); }
      };
      return work(tx);
    }
  };
}
const args = { ownerUid: owner, workspaceId: workspace, actorUid: employee, operationId, saleId, edits: [{ lineIndex: 0, newPrice: 1800 }], now: 120000 };

test("employee price edit changes only the requested unit price and appends an audit record atomically", async () => {
  const db = fakeDb();
  const receipt = await editEmployeeSalePrices({ db, ...args });
  assert.equal(receipt.status, "committed");
  assert.equal(receipt.changedLineCount, 1);
  assert.equal(db.writes.length, 3);
  const saleWrite = db.writes.find(row => row[0] === "replace" && row[1].endsWith("/sal/" + saleId));
  const updated = JSON.parse(saleWrite[2].d);
  assert.equal(updated.lines[0].p, "1800");
  assert.equal(updated.lines[0].q, "2");
  assert.equal(updated.lines[0].c, "700");
  assert.equal(updated.lines[1].p, "900");
  assert.equal(updated.no, "14");
  assert.equal(updated.cust, "Customer");
  assert.equal(updated.accountFxRate, "150");
  assert.equal(updated.priceEdits.length, 1);
  assert.deepEqual(updated.priceEdits[0], {
    lineIndex: 0, item: "Fabric A", oldPrice: "1500", newPrice: "1800", at: 120000, actorUid: employee
  });
  const settingsWrite = db.writes.find(row => row[0] === "replace" && row[1].endsWith("/employeeGateway/settings"));
  assert.equal(settingsWrite[2].stockRevision, 8);
  assert.equal("profit" in receipt, false);
});

test("ignores client-supplied quantity, material, cost, and profit fields", async () => {
  const db = fakeDb();
  await editEmployeeSalePrices({ db, ...args, edits: [{ lineIndex: 0, newPrice: 1800, quantity: 999, itemId: "other", cost: 0, profit: 99999 }] });
  const updated = JSON.parse(db.writes.find(row => row[0] === "replace" && row[1].endsWith("/sal/" + saleId))[2].d);
  assert.equal(updated.lines[0].q, "2");
  assert.equal(updated.lines[0].mid, "m1");
  assert.equal(updated.lines[0].c, "700");
});

test("rejects inactive/non-employee actors and leaves all records untouched", async () => {
  for (const member of [null, { role: "manager", active: true }, { role: "employee", active: false }]) {
    const db = fakeDb({ member });
    await assert.rejects(() => editEmployeeSalePrices({ db, ...args }), { code: "employee_inactive" });
    assert.equal(db.writes.length, 0);
  }
});

test("rejects missing, void, malformed invoices and invalid line indexes without writes", async () => {
  for (const sale of [null, { ...original, void: true }, { ...original, lines: [] }]) {
    const db = fakeDb({ sale });
    await assert.rejects(() => editEmployeeSalePrices({ db, ...args }), { code: "sale_not_found" === (sale === null ? "sale_not_found" : "") ? "sale_not_found" : "sale_not_editable" });
    assert.equal(db.writes.length, 0);
  }
  const db = fakeDb();
  await assert.rejects(() => editEmployeeSalePrices({ db, ...args, edits: [{ lineIndex: 9, newPrice: 2000 }] }), { code: "price_edit_line_missing" });
  assert.equal(db.writes.length, 0);
});

test("requires a trusted fresh owner sync lease and a valid employee gateway", async () => {
  const cases = [
    [{ ...settings, employeeGatewayEnabled: false }, lease, "employee_gateway_disabled"],
    [settings, null, "manager_sync_lease_unavailable"],
    [settings, { ...lease, ownerDeviceOnline: false }, "manager_device_offline"]
  ];
  for (const [setting, ownerLease, code] of cases) {
    const db = fakeDb({ setting, ownerLease });
    await assert.rejects(() => editEmployeeSalePrices({ db, ...args }), { code });
    assert.equal(db.writes.length, 0);
  }
});

test("rejects a no-op price edit without writing", async () => {
  const db = fakeDb();
  await assert.rejects(() => editEmployeeSalePrices({ db, ...args, edits: [{ lineIndex: 0, newPrice: 1500 }] }), { code: "no_price_change" });
  assert.equal(db.writes.length, 0);
});


test("rejects stale, mismatched, foreign, or unconfirmed owner sync leases without writes", async () => {
  const cases = [
    [{ ...lease, stockRevision: 6 }, "manager_sync_revision_mismatch"],
    [{ ...lease, ownerUid: "another_owner" }, "manager_sync_lease_unavailable"],
    [{ ...lease, lastSuccessfulSyncAt: 80000 }, "manager_sync_lease_expired"],
    [{ ...lease, lastSuccessfulSyncAt: 120001 }, "manager_sync_lease_expired"],
    [{ ...lease, pendingWrites: 1 }, "manager_has_unsynced_changes"]
  ];
  for (const [ownerLease, code] of cases) {
    const db = fakeDb({ ownerLease });
    await assert.rejects(() => editEmployeeSalePrices({ db, ...args }), { code });
    assert.equal(db.writes.length, 0, code + " must not write");
  }
});

test("rejects a malformed owner revision before changing a saved invoice", async () => {
  const db = fakeDb({ setting: { ...settings, stockRevision: "7" } });
  await assert.rejects(() => editEmployeeSalePrices({ db, ...args }), { code: "stock_revision_missing" });
  assert.equal(db.writes.length, 0);
});
