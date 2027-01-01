import test from "node:test";
import assert from "node:assert/strict";
import { createProductionStoresSalePriceEditService } from "../src/stores-production-sale-price-edit-firestore.mjs";

const STORE = "store-prod-price-edit";
const session = { uid: "employee-1", storeId: STORE, role: "employee",
  email: "employee@example.test", emailVerified: true };
const root = "stores/" + STORE;
const headerPath = root + "/sales/sale-1";
const linesPath = headerPath + "/lines";
const auditPath = headerPath + "/priceEdits/edit-1";

function harness({ voided = false, existingAudit = false } = {}) {
  const docs = new Map([
    [headerPath, { id: "sale-1", no: "105", ts: 1000, disc: 2, void: voided }],
    [linesPath + "/1", { mid: "m1", rid: "r1", name: "بالمن/1", q: 2, p: 3 }],
    [linesPath + "/2", { mid: "m1", rid: "r2", name: "بالمن/2", q: 4, p: 5 }]
  ]);
  if (existingAudit) docs.set(auditPath, { lineIndex: 0 });
  const reads = [], writes = [];
  const api = {
    doc(_db, ...parts) { return parts.join("/"); },
    collection(_db, ...parts) { return parts.join("/"); },
    serverTimestamp() { return "SERVER_TIMESTAMP"; },
    async runTransaction(_db, callback) {
      const staged = new Map();
      const tx = {
        async get(path) {
          reads.push(path);
          if (path === linesPath) {
            const docsInCollection = [...docs.entries()]
              .filter(([key]) => key.startsWith(linesPath + "/"))
              .map(([key, value]) => ({ id: key.slice(linesPath.length + 1), data: () => structuredClone(value) }));
            return { docs: docsInCollection };
          }
          const value = staged.has(path) ? staged.get(path) : docs.get(path);
          return { exists: () => value !== undefined, data: () => value === undefined ? undefined : structuredClone(value) };
        },
        update(path, value) {
          const prior = docs.get(path);
          if (!prior) throw new Error("not-found:" + path);
          staged.set(path, { ...structuredClone(prior), ...structuredClone(value) });
          writes.push({ type: "update", path, value: structuredClone(value) });
        },
        set(path, value) {
          staged.set(path, structuredClone(value));
          writes.push({ type: "set", path, value: structuredClone(value) });
        }
      };
      const result = await callback(tx);
      for (const [path, value] of staged) docs.set(path, value);
      return result;
    }
  };
  return { api, db: {}, docs, reads, writes };
}

test("employee edits one nested line and appends the exact nested audit shape atomically", async () => {
  const h = harness();
  const service = createProductionStoresSalePriceEditService(h.api, h.db, session);
  const result = await service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-1", lineIndex: 1, newPrice: 6
  });
  assert.equal(result.total, 30);
  assert.equal(result.netTotal, 28);
  assert.equal(result.deltaTotal, 4);
  assert.equal(h.docs.get(linesPath + "/2").p, 6);
  assert.equal(h.docs.get(linesPath + "/1").p, 3);
  assert.deepEqual(h.docs.get(auditPath), {
    lineIndex: 1, item: "بالمن/2", oldPrice: 5, newPrice: 6, at: "SERVER_TIMESTAMP"
  });
  assert.deepEqual(h.writes.map(write => [write.type, write.path]), [
    ["update", linesPath + "/2"], ["set", auditPath]
  ]);
  assert.equal(h.writes.some(write => /privateFinance|customerAccounts|movements/.test(write.path)), false);
  assert.equal(h.writes.some(write => write.path === headerPath), false);
});

test("manager can use the same price-only adapter", async () => {
  const h = harness();
  const service = createProductionStoresSalePriceEditService(h.api, h.db, {
    ...session, role: "manager", uid: "manager-1"
  });
  const result = await service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-1", lineIndex: 0, newPrice: 4
  });
  assert.equal(result.total, 28);
});

test("fails closed for a linked customer-account invoice until ledger reconciliation is atomic", async () => {
  const h = harness();
  h.docs.set(headerPath, { id: "sale-1", no: "105", ts: 1000, disc: 2, void: false, customerKey: "customer-1" });
  const service = createProductionStoresSalePriceEditService(h.api, h.db, session);
  await assert.rejects(service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-credit-1", lineIndex: 0, newPrice: 4
  }), { code: "credit_invoice_price_edit_requires_atomic_account_ledger" });
  assert.equal(h.writes.length, 0);
});

test("rejects duplicate audit IDs, void invoices and invalid sessions without writes", async () => {
  const duplicate = harness({ existingAudit: true });
  const service = createProductionStoresSalePriceEditService(duplicate.api, duplicate.db, session);
  await assert.rejects(service.editInvoiceLinePrice({
    saleId: "sale-1", priceEditId: "edit-1", lineIndex: 0, newPrice: 4
  }), { code: "price_edit_already_exists" });
  assert.equal(duplicate.writes.length, 0);
  const voided = harness({ voided: true });
  await assert.rejects(createProductionStoresSalePriceEditService(voided.api, voided.db, session)
    .editInvoiceLinePrice({ saleId: "sale-1", priceEditId: "edit-1", lineIndex: 0, newPrice: 4 }),
    { code: "price_edit_requires_posted_invoice" });
  assert.equal(voided.writes.length, 0);
  assert.throws(() => createProductionStoresSalePriceEditService({}, {}, {
    ...session, emailVerified: false
  }), { code: "verified_active_store_member_required" });
});
