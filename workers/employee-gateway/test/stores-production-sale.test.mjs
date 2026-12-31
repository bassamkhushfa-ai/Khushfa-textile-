import test from "node:test";
import assert from "node:assert/strict";
import { createProductionStoresSale } from "../src/stores-production-sale.mjs";

const session = { uid: "manager-1", email: "manager@example.test", emailVerified: true, role: "manager", storeId: "store-1" };
const material = "stores/store-1/inventory/fabric-1";
const roll = material + "/rolls/roll-1";
const cost = "stores/store-1/privateFinanceInventory/fabric-1";
const seed = () => ({
  [material]: { id: "fabric-1", name: "بالمن 1" },
  [roll]: { id: "roll-1", name: "رول 1", open: 12, warehouse: "1",
    available: 12, revision: 1, lastMovementId: "" },
  [cost]: { materialId: "fabric-1", rolls: {
    "roll-1": { quantity: 12, remainingCostValue: 24, averageUnitCost: 2, revision: 1 }
  } }
});
function harness(initial = seed()) {
  const data = new Map(Object.entries(initial)), writes = [];
  const api = {
    doc: (_db, ...parts) => ({ path: parts.join("/") }),
    serverTimestamp: () => "SERVER_TIME",
    runTransaction: async (_db, callback) => callback({
      get: async ref => ({ exists: () => data.has(ref.path), data: () => data.get(ref.path) }),
      set: (ref, value) => { writes.push({ op: "set", path: ref.path, value }); data.set(ref.path, value); },
      update: (ref, value) => { writes.push({ op: "update", path: ref.path, value }); data.set(ref.path, { ...data.get(ref.path), ...value }); }
    })
  };
  return { api, data, writes };
}
const args = (saleId = "sale-1", lines = [{ materialId: "fabric-1", rollId: "roll-1",
  name: "بالمن/1", quantity: 5, salePrice: 4 }]) => ({
  saleId, invoiceNo: "INV-001", kind: "retail", date: "2026-12-31",
  timestamp: 1798700000000, currency: "USD", customerName: "عميل نقدي",
  discount: 1, lines
});

test("posts production-shaped invoice, lines, guarded balance, movement and private cost atomically", async () => {
  const h = harness(), service = createProductionStoresSale(h.api, {}, session);
  const result = await service.postSale(args());
  assert.equal(result.total, 20);
  assert.equal(result.netTotal, 19);
  assert.equal(h.data.get("stores/store-1/sales/sale-1").id, "sale-1");
  assert.deepEqual(Object.keys(h.data.get("stores/store-1/sales/sale-1")).sort(),
    ["id","no","ts","d","cust","kind","type","currency","disc","note","void"].sort());
  assert.deepEqual(h.data.get("stores/store-1/sales/sale-1/lines/1"), {
    mid: "fabric-1", rid: "roll-1", name: "بالمن/1", q: 5, p: 4, external: false
  });
  assert.deepEqual(h.data.get(roll), { id: "roll-1", name: "رول 1", open: 12, warehouse: "1",
    available: 7, revision: 2, lastMovementId: "sale_sale-1_0" });
  assert.deepEqual(h.data.get("stores/store-1/movements/sale_sale-1_0"), {
    id: "sale_sale-1_0", mid: "fabric-1", rid: "roll-1",
    t: "out", q: 5, ts: 1798700000000, d: "2026-12-31"
  });
  assert.equal(h.data.get(cost).rolls["roll-1"].quantity, 7);
  assert.equal(h.data.get(cost).rolls["roll-1"].remainingCostValue, 14);
  assert.equal(h.data.get("stores/store-1/privateFinanceSales/sale-1").grossProfit, 10);
  assert.equal(h.writes.length, 6);
});

test("aggregates repeated invoice lines into one guarded roll deduction", async () => {
  const h = harness(), service = createProductionStoresSale(h.api, {}, session);
  await service.postSale(args("sale-repeat", [
    { materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1", quantity: 2, salePrice: 4 },
    { materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1", quantity: 3, salePrice: 4 }
  ]));
  assert.equal(h.data.get(roll).available, 7);
  assert.equal(h.writes.filter(x => x.path.includes("/movements/")).length, 1);
  assert.ok(h.data.has("stores/store-1/sales/sale-repeat/lines/1"));
  assert.ok(h.data.has("stores/store-1/sales/sale-repeat/lines/2"));
});

test("rejects oversell, duplicate invoice, mismatched private cost and unsupported external line without writes", async () => {
  const h = harness(), service = createProductionStoresSale(h.api, {}, session);
  await assert.rejects(service.postSale(args("oversell", [
    { materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1", quantity: 13, salePrice: 4 }
  ])), { code: "insufficient_roll_stock" });
  h.data.set("stores/store-1/sales/duplicate", { id: "duplicate" });
  await assert.rejects(service.postSale(args("duplicate")), { code: "store_sale_already_exists" });
  h.data.get(cost).rolls["roll-1"].quantity = 11;
  await assert.rejects(service.postSale(args("bad-cost")), { code: "store_sale_roll_cost_missing_or_mismatched" });
  await assert.rejects(service.postSale(args("external", [
    { materialId: "fabric-1", rollId: "roll-1", name: "طلب خارجي", quantity: 1, salePrice: 4, external: true }
  ])), { code: "external_line_not_supported_by_guarded_stock_sale" });
  assert.equal(h.writes.length, 0);
});

test("rejects discounts above invoice total and employee sessions", async () => {
  const h = harness(), service = createProductionStoresSale(h.api, {}, session);
  await assert.rejects(service.postSale({ ...args("discount"), discount: 21 }), { code: "store_sale_discount_exceeds_total" });
  assert.equal(h.writes.length, 0);
  assert.throws(() => createProductionStoresSale(h.api, {}, { ...session, role: "employee" }),
    { code: "verified_active_store_manager_required" });
});
