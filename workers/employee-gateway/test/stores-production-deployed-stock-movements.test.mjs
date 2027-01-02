import test from "node:test";
import assert from "node:assert/strict";
import { createDeployedSchemaStockMovements } from "../src/stores-production-deployed-stock-movements.mjs";

const session = {
  uid: "manager-1", email: "manager@example.test", emailVerified: true,
  role: "manager", storeId: "store-1"
};
const date = { day: "2026-12-31", timestamp: 1798700000000 };
const materialPath = "stores/store-1/inventory/fabric-1";
const rollPath = materialPath + "/rolls/roll-1";
const costPath = "stores/store-1/privateFinanceInventory/fabric-1";
const movementRoot = "stores/store-1/movements";

function harness(seed = {}) {
  const data = new Map(Object.entries(seed));
  const writes = [];
  const snapshot = (path, value) => ({
    id: path.split("/").pop(), ref: { path },
    exists: () => data.has(path), data: () => value
  });
  const api = {
    doc: (_db, ...parts) => ({ path: parts.join("/") }),
    collection: (_db, ...parts) => ({ path: parts.join("/") }),
    where: (field, op, value) => ({ field, op, value }),
    query: (collection, filter) => ({ path: collection.path, filter }),
    getDocs: async query => {
      const prefix = query.path + "/";
      const docs = [...data.entries()]
        .filter(([path, value]) => path.startsWith(prefix) &&
          value[query.filter.field] === query.filter.value)
        .map(([path, value]) => snapshot(path, value));
      return { docs };
    },
    serverTimestamp: () => "SERVER_TIME",
    runTransaction: async (_db, callback) => callback({
      get: async ref => snapshot(ref.path, data.get(ref.path)),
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
function seeded({ quantity = 10, cost = 20, movement = null } = {}) {
  const seed = {
    [materialPath]: { id: "fabric-1", gid: "بالمن", name: "بالمن 1" },
    [rollPath]: { id: "roll-1", name: "رول 1", open: 10, warehouse: "2" },
    [costPath]: { materialId: "fabric-1", rolls: {
      "roll-1": {
        quantity, remainingCostValue: cost,
        averageUnitCost: quantity ? cost / quantity : 0, revision: 1
      }
    } }
  };
  if (movement) seed[movementRoot + "/" + movement.id] = movement;
  return seed;
}

test("manual stock-in writes deployed movement fields and weighted-average private cost atomically", async () => {
  const h = harness(seeded());
  const service = createDeployedSchemaStockMovements(h.api, {}, session);
  const result = await service.postMovement({
    materialId: "fabric-1", rollId: "roll-1", movementId: "manual-in-1",
    type: "in", quantity: 5, unitCost: 4, date
  });
  assert.equal(result.available, 15);
  assert.deepEqual(h.data.get(rollPath), { id: "roll-1", name: "رول 1", open: 10, warehouse: "2", available: 15, revision: 1, lastMovementId: "manual-in-1" });
  assert.deepEqual(h.data.get(movementRoot + "/manual-in-1"), {
    id: "manual-in-1", mid: "fabric-1", rid: "roll-1",
    t: "in", q: 5, ts: date.timestamp, d: date.day
  });
  assert.deepEqual(h.data.get(costPath).rolls["roll-1"], {
    quantity: 15, remainingCostValue: 40, averageUnitCost: 2.6667, revision: 2
  });
  assert.equal(h.data.get(rollPath).open, 10);
  assert.equal(h.writes.length, 3);
});

test("manual stock-out deducts at current weighted average", async () => {
  const h = harness(seeded());
  const service = createDeployedSchemaStockMovements(h.api, {}, session);
  const result = await service.postMovement({
    materialId: "fabric-1", rollId: "roll-1", movementId: "manual-out-1",
    type: "out", quantity: 3, date
  });
  assert.equal(result.available, 7);
  assert.equal(h.data.get(rollPath).available, 7);
  assert.equal(h.data.get(rollPath).revision, 1);
  assert.equal(h.data.get(movementRoot + "/manual-out-1").q, 3);
  assert.deepEqual(h.data.get(costPath).rolls["roll-1"], {
    quantity: 7, remainingCostValue: 14, averageUnitCost: 2, revision: 2
  });
});

test("positive and negative adjustments preserve signed deployed movement quantity", async () => {
  const positive = harness(seeded());
  const positiveService = createDeployedSchemaStockMovements(positive.api, {}, session);
  await positiveService.postMovement({
    materialId: "fabric-1", rollId: "roll-1", movementId: "adjust-plus",
    type: "adj", quantity: 2, unitCost: 3, date
  });
  assert.equal(positive.data.get(movementRoot + "/adjust-plus").q, 2);
  assert.equal(positive.data.get(costPath).rolls["roll-1"].quantity, 12);

  const negative = harness(seeded());
  const negativeService = createDeployedSchemaStockMovements(negative.api, {}, session);
  await negativeService.postMovement({
    materialId: "fabric-1", rollId: "roll-1", movementId: "adjust-minus",
    type: "adj", quantity: -2, date
  });
  assert.equal(negative.data.get(movementRoot + "/adjust-minus").q, -2);
  assert.equal(negative.data.get(costPath).rolls["roll-1"].quantity, 8);
});

test("positive manual stock-in without an explicit unit cost is rejected without writes", async () => {
  const h = harness(seeded());
  const service = createDeployedSchemaStockMovements(h.api, {}, session);
  await assert.rejects(() => service.postMovement({
    materialId: "fabric-1", rollId: "roll-1", movementId: "missing-cost",
    type: "in", quantity: 2, date
  }), /manual_stock_in_requires_unit_cost/);
  assert.equal(h.writes.length, 0);
});

test("overselling, duplicate movement IDs and mismatched private balances fail closed", async () => {
  const oversell = harness(seeded());
  const oversellService = createDeployedSchemaStockMovements(oversell.api, {}, session);
  await assert.rejects(() => oversellService.postMovement({
    materialId: "fabric-1", rollId: "roll-1", movementId: "too-much",
    type: "out", quantity: 11, date
  }), /insufficient_roll_stock/);
  assert.equal(oversell.writes.length, 0);

  const duplicate = harness({
    ...seeded(),
    [movementRoot + "/already-used"]: {
      id: "already-used", mid: "fabric-1", rid: "roll-1",
      t: "in", q: 1, ts: date.timestamp, d: date.day
    }
  });
  const duplicateService = createDeployedSchemaStockMovements(duplicate.api, {}, session);
  await assert.rejects(() => duplicateService.postMovement({
    materialId: "fabric-1", rollId: "roll-1", movementId: "already-used",
    type: "in", quantity: 1, unitCost: 2, date
  }), /stock_movement_already_exists/);
  assert.equal(duplicate.writes.length, 0);

  const mismatch = harness(seeded({ quantity: 9, cost: 18 }));
  const mismatchService = createDeployedSchemaStockMovements(mismatch.api, {}, session);
  await assert.rejects(() => mismatchService.postMovement({
    materialId: "fabric-1", rollId: "roll-1", movementId: "bad-ledger",
    type: "in", quantity: 1, unitCost: 2, date
  }), /movement_cost_stock_balance_mismatch/);
  assert.equal(mismatch.writes.length, 0);
});

test("requires a verified manager and valid date/warehouse schema", async () => {
  const h = harness(seeded());
  assert.throws(() => createDeployedSchemaStockMovements(h.api, {}, {
    ...session, role: "employee"
  }), /verified_active_store_manager_required/);
  const service = createDeployedSchemaStockMovements(h.api, {}, session);
  await assert.rejects(() => service.postMovement({
    materialId: "fabric-1", rollId: "roll-1", movementId: "bad-date",
    type: "in", quantity: 1, unitCost: 2, date: {}
  }), /invalid_manual_movement_date/);
  assert.equal(h.writes.length, 0);
});
