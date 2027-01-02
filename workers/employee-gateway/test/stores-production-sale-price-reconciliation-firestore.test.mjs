import test from "node:test";
import assert from "node:assert/strict";
import { createProductionSalePriceReconciliationService } from "../src/stores-production-sale-price-reconciliation-firestore.mjs";

const session = { uid: "manager-1", email: "manager@example.test",
  emailVerified: true, role: "manager", storeId: "store-1" };
const root = "stores/store-1";
const sale = root + "/sales/sale-1";
const lines = sale + "/lines";
const edits = sale + "/priceEdits";
const finance = root + "/privateFinanceSales/sale-1";
function harness({ withEdit = true, customerKey = undefined, voided = false } = {}) {
  const docs = new Map([
    [sale, { id: "sale-1", disc: 1, void: voided, ...(customerKey ? { customerKey } : {}) }],
    [lines + "/1", { name: "بالمن/1", q: 2, p: 6 }],
    [lines + "/2", { name: "بالمن/2", q: 1, p: 4 }],
    [finance, { saleId: "sale-1", revenue: 10, costOfGoods: 5, grossProfit: 5 }]
  ]);
  if (withEdit) docs.set(edits + "/edit-1", {
    lineIndex: 0, item: "بالمن/1", oldPrice: 3, newPrice: 6, at: 123
  });
  const writes = [];
  const api = {
    doc(_db, ...parts) { return parts.join("/"); },
    collection(_db, ...parts) { return parts.join("/"); },
    serverTimestamp() { return "SERVER_TIME"; },
    async runTransaction(_db, callback) {
      const staged = new Map();
      const tx = {
        async get(path) {
          if (path === lines || path === edits) {
            const docsInCollection = [...docs.entries()]
              .filter(([key]) => key.startsWith(path + "/"))
              .map(([key, value]) => ({ id: key.slice(path.length + 1), data: () => structuredClone(value) }));
            return { docs: docsInCollection };
          }
          const value = staged.has(path) ? staged.get(path) : docs.get(path);
          return { exists: () => value !== undefined,
            data: () => value === undefined ? undefined : structuredClone(value) };
        },
        update(path, value) {
          const prior = docs.get(path);
          if (!prior) throw new Error("not-found:" + path);
          staged.set(path, { ...structuredClone(prior), ...structuredClone(value) });
          writes.push({ path, value: structuredClone(value) });
        }
      };
      const result = await callback(tx);
      for (const [path, value] of staged) docs.set(path, value);
      return result;
    }
  };
  return { api, docs, writes };
}
test("manager reconciles private revenue and profit from current nested invoice lines", async () => {
  const h = harness();
  const service = createProductionSalePriceReconciliationService(h.api, {}, session);
  const result = await service.reconcileSalePriceEdits({ saleId: "sale-1" });
  assert.equal(result.revenue, 15);
  assert.equal(result.grossRevenue, 16);
  assert.equal(result.discount, 1);
  assert.equal(result.costOfGoods, 5);
  assert.equal(result.grossProfit, 10);
  assert.equal(result.changed, true);
  assert.equal(h.docs.get(finance).revenue, 15);
  assert.equal(h.docs.get(finance).grossProfit, 10);
  assert.equal(h.docs.get(finance).priceReconciliationRevision, 1);
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].path, finance);
});
test("reconciliation is idempotent and does not create repeated writes", async () => {
  const h = harness();
  h.docs.set(finance, { saleId: "sale-1", revenue: 15, costOfGoods: 5, grossProfit: 10,
    priceReconciliationRevision: 1 });
  const result = await createProductionSalePriceReconciliationService(h.api, {}, session)
    .reconcileSalePriceEdits({ saleId: "sale-1" });
  assert.equal(result.changed, false);
  assert.equal(h.writes.length, 0);
});
test("reports customer-account reconciliation separately without writing account data", async () => {
  const h = harness({ customerKey: "cust-1" });
  const result = await createProductionSalePriceReconciliationService(h.api, {}, session)
    .reconcileSalePriceEdits({ saleId: "sale-1" });
  assert.equal(result.customerAccountStatus, "requires_separate_account_reconciliation");
  assert.equal(h.writes.some(write => write.path.includes("customerAccounts")), false);
});
test("requires manager, a price-edit audit, valid private cost and non-void invoice", async () => {
  const h = harness({ withEdit: false });
  await assert.rejects(createProductionSalePriceReconciliationService(h.api, {}, session)
    .reconcileSalePriceEdits({ saleId: "sale-1" }), { code: "store_sale_has_no_price_edits" });
  const voided = harness({ voided: true });
  await assert.rejects(createProductionSalePriceReconciliationService(voided.api, {}, session)
    .reconcileSalePriceEdits({ saleId: "sale-1" }), { code: "cannot_reconcile_void_sale" });
  assert.throws(() => createProductionSalePriceReconciliationService({}, {}, {
    ...session, role: "employee"
  }), { code: "verified_active_store_manager_required" });
});
