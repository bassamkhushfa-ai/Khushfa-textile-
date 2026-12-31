import test from "node:test";
import assert from "node:assert/strict";
import { createProductionStockPurchase } from "../src/stores-production-stock-purchase.mjs";

const session = { uid: "manager-1", email: "manager@example.test", emailVerified: true, role: "manager", storeId: "store-1" };
const date = { day: "2026-12-31", timestamp: 1798700000000 };

function harness(seed = {}) {
  const data = new Map(Object.entries(seed));
  const writes = [];
  const api = {
    doc: (_db, ...parts) => ({ path: parts.join("/") }),
    collection: (_db, ...parts) => ({ path: parts.join("/") }),
    serverTimestamp: () => "SERVER_TIME",
    runTransaction: async (_db, callback) => callback({
      get: async ref => {
        if (ref.path === "stores/store-1/movements") {
          const prefix = ref.path + "/";
          const docs = [...data.entries()].filter(([path]) => path.startsWith(prefix)).map(([path, value]) => ({
            id: path.slice(prefix.length), data: () => value
          }));
          return { docs };
        }
        const value = data.get(ref.path);
        return { id: ref.path.split("/").pop(), exists: () => data.has(ref.path), data: () => value };
      },
      set: (ref, value) => {
        writes.push({ op: "set", path: ref.path, value });
        data.set(ref.path, value);
      },
      update: (ref, value) => {
        writes.push({ op: "update", path: ref.path, value });
        data.set(ref.path, { ...data.get(ref.path), ...value });
      }
    })
  };
  return { api, data, writes };
}
const materialPath = "stores/store-1/inventory/fabric-1";
const rollPath = materialPath + "/rolls/roll-1";
const costPath = "stores/store-1/privateFinanceInventory/fabric-1";
const movementPath = "stores/store-1/movements";

test("new purchased roll uses exact deployed roll schema and one inbound movement", async () => {
  const h = harness({ [materialPath]: { id: "fabric-1", name: "بالمن 1" } });
  const service = createProductionStockPurchase(h.api, {}, session);
  const result = await service.postPurchase({
    purchaseId: "p-new", supplier: "Supplier A", date,
    lines: [{ materialId: "fabric-1", rollId: "roll-1", rollName: "رول جديد",
      name: "بالمن/1", quantity: 10, unitCost: 4.5, warehouse: "2" }]
  });
  assert.equal(result.totalQuantity, 10);
  assert.deepEqual(h.data.get(rollPath), {
    id: "roll-1", name: "رول جديد", open: 0, warehouse: "2"
  });
  assert.deepEqual(h.data.get(movementPath + "/purchase_p-new_0"), {
    id: "purchase_p-new_0", mid: "fabric-1", rid: "roll-1",
    t: "in", q: 10, ts: date.timestamp, d: date.day
  });
  assert.equal(h.data.get(costPath).rolls["roll-1"].remainingCostValue, 45);
  assert.equal(h.data.get("stores/store-1/purchases/p-new").lines.length, 1);
  assert.equal(h.writes.some(write => write.path === rollPath && write.op === "update"), false);
});

test("existing roll purchase adds movement only and applies weighted average", async () => {
  const h = harness({
    [materialPath]: { id: "fabric-1", name: "بالمن 1" },
    [rollPath]: { id: "roll-1", name: "رول 1", open: 10, warehouse: "1" },
    [costPath]: { materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 10, remainingCostValue: 20, averageUnitCost: 2, revision: 3 }
    } }
  });
  const service = createProductionStockPurchase(h.api, {}, session);
  const result = await service.postPurchase({
    purchaseId: "p-existing", date,
    lines: [{ materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1",
      quantity: 4, unitCost: 1.5, warehouse: "1" }]
  });
  assert.equal(result.totalQuantity, 4);
  assert.deepEqual(h.data.get(rollPath), {
    id: "roll-1", name: "رول 1", open: 10, warehouse: "1"
  });
  assert.deepEqual(h.data.get(movementPath + "/purchase_p-existing_0"), {
    id: "purchase_p-existing_0", mid: "fabric-1", rid: "roll-1",
    t: "in", q: 4, ts: date.timestamp, d: date.day
  });
  assert.equal(h.data.get(costPath).rolls["roll-1"].quantity, 14);
  assert.equal(h.data.get(costPath).rolls["roll-1"].remainingCostValue, 26);
  assert.equal(h.data.get(costPath).rolls["roll-1"].averageUnitCost, 1.8571);
  assert.equal(h.writes.some(write => write.path === rollPath && write.op === "update"), false);
});

test("available quantity is reconciled from opening plus movement history", async () => {
  const h = harness({
    [materialPath]: { id: "fabric-1", name: "بالمن 1" },
    [rollPath]: { id: "roll-1", name: "رول 1", open: 10, warehouse: "1" },
    [movementPath + "/sale_1"]: { id: "sale_1", mid: "fabric-1", rid: "roll-1", t: "out", q: 3, ts: date.timestamp, d: date.day },
    [costPath]: { materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 7, remainingCostValue: 14, averageUnitCost: 2, revision: 2 }
    } }
  });
  const service = createProductionStockPurchase(h.api, {}, session);
  await service.postPurchase({
    purchaseId: "p-after-sale", date,
    lines: [{ materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1",
      quantity: 5, unitCost: 3, warehouse: "1" }]
  });
  assert.equal(h.data.get(costPath).rolls["roll-1"].quantity, 12);
  assert.equal(h.data.get(costPath).rolls["roll-1"].remainingCostValue, 29);
});

test("depleted existing roll can be replenished with the new purchase cost", async () => {
  const h = harness({
    [materialPath]: { id: "fabric-1", name: "بالمن 1" },
    [rollPath]: { id: "roll-1", name: "رول 1", open: 10, warehouse: "1" },
    [movementPath + "/sale_all"]: { id: "sale_all", mid: "fabric-1", rid: "roll-1", t: "out", q: 10, ts: date.timestamp, d: date.day },
    [costPath]: { materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 0, remainingCostValue: 0, averageUnitCost: 0, revision: 4 }
    } }
  });
  const service = createProductionStockPurchase(h.api, {}, session);
  await service.postPurchase({
    purchaseId: "p-refill", date,
    lines: [{ materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1",
      quantity: 6, unitCost: 2.25, warehouse: "1" }]
  });
  const cost = h.data.get(costPath).rolls["roll-1"];
  assert.equal(cost.quantity, 6);
  assert.equal(cost.remainingCostValue, 13.5);
  assert.equal(cost.averageUnitCost, 2.25);
  assert.equal(cost.revision, 5);
});

test("rejects duplicate purchase, missing material and mismatched private cost without writes", async () => {
  const h = harness({
    [materialPath]: { id: "fabric-1", name: "بالمن 1" },
    [rollPath]: { id: "roll-1", name: "رول 1", open: 10, warehouse: "1" },
    [costPath]: { materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 9, remainingCostValue: 18, averageUnitCost: 2, revision: 1 }
    } },
    "stores/store-1/purchases/duplicate": { id: "duplicate" }
  });
  const service = createProductionStockPurchase(h.api, {}, session);
  const line = { materialId: "fabric-1", rollId: "roll-1", name: "بالمن/1",
    quantity: 2, unitCost: 3, warehouse: "1" };
  await assert.rejects(service.postPurchase({ purchaseId: "duplicate", date, lines: [line] }),
    { code: "purchase_already_exists" });
  await assert.rejects(service.postPurchase({ purchaseId: "missing", date,
    lines: [{ ...line, materialId: "missing" }] }), { code: "purchase_material_not_found" });
  await assert.rejects(service.postPurchase({ purchaseId: "bad-cost", date, lines: [line] }),
    { code: "purchase_cost_balance_mismatch" });
  assert.equal(h.writes.length, 0);
});

test("requires a verified manager session", () => {
  const h = harness();
  assert.throws(() => createProductionStockPurchase(h.api, {}, { ...session, role: "employee" }),
    { code: "verified_active_store_manager_required" });
});
