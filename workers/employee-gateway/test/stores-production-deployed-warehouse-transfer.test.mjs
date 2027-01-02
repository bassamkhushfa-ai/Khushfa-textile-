import test from "node:test";
import assert from "node:assert/strict";
import { createDeployedSchemaWarehouseTransfer } from "../src/stores-production-deployed-warehouse-transfer.mjs";

const session = {
  uid: "manager-1", email: "manager@example.test", emailVerified: true,
  role: "manager", storeId: "store-1"
};
const date = { day: "2026-12-31", timestamp: 1798700000000 };
const materialPath = "stores/store-1/inventory/fabric-1";
const sourcePath = materialPath + "/rolls/roll-1";
const targetPath = materialPath + "/rolls/roll-2";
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
        writes.push({ path: ref.path, value });
        data.set(ref.path, value);
      },
      update: (ref, value) => {
        writes.push({ path: ref.path, value, op: "update" });
        data.set(ref.path, { ...data.get(ref.path), ...value });
      }
    })
  };
  return { api, data, writes };
}
function seeded() {
  return {
    [materialPath]: { id: "fabric-1", gid: "بالمن", name: "بالمن 1" },
    [sourcePath]: { id: "roll-1", name: "رول 1", open: 10, warehouse: "1" },
    [targetPath]: { id: "roll-2", name: "رول 2", open: 5, warehouse: "2" },
    [costPath]: { materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 10, remainingCostValue: 20, averageUnitCost: 2, revision: 1 },
      "roll-2": { quantity: 5, remainingCostValue: 15, averageUnitCost: 3, revision: 1 }
    } }
  };
}
const invoke = (h, args = {}) => createDeployedSchemaWarehouseTransfer(h.api, {}, session).transfer({
  materialId: "fabric-1", fromRollId: "roll-1", toRollId: "roll-2",
  transferId: "transfer-1", quantity: 4, date, ...args
});

test("warehouse transfer moves stock and proportional weighted-average cost atomically", async () => {
  const h = harness(seeded());
  const result = await invoke(h);
  assert.equal(result.from.available, 6);
  assert.equal(result.to.available, 9);
  assert.equal(result.transferredCostValue, 8);
  assert.deepEqual(h.data.get(movementRoot + "/tr_out_transfer-1"), {
    id: "tr_out_transfer-1", mid: "fabric-1", rid: "roll-1",
    t: "out", q: 4, ts: date.timestamp, d: date.day
  });
  assert.deepEqual(h.data.get(movementRoot + "/tr_in_transfer-1"), {
    id: "tr_in_transfer-1", mid: "fabric-1", rid: "roll-2",
    t: "in", q: 4, ts: date.timestamp, d: date.day
  });
  const rolls = h.data.get(costPath).rolls;
  assert.deepEqual(rolls["roll-1"], {
    quantity: 6, remainingCostValue: 12, averageUnitCost: 2, revision: 2
  });
  assert.deepEqual(rolls["roll-2"], {
    quantity: 9, remainingCostValue: 23, averageUnitCost: 2.5556, revision: 2
  });
  assert.equal(h.writes.length, 5);
  assert.deepEqual(
    [h.data.get(sourcePath).available, h.data.get(sourcePath).revision, h.data.get(sourcePath).lastMovementId],
    [6, 1, "tr_out_transfer-1"]
  );
  assert.deepEqual(
    [h.data.get(targetPath).available, h.data.get(targetPath).revision, h.data.get(targetPath).lastMovementId],
    [9, 1, "tr_in_transfer-1"]
  );
  assert.equal(h.data.get(sourcePath).warehouse, "1");
  assert.equal(h.data.get(targetPath).warehouse, "2");
});

test("transfer rejects same warehouse, insufficient source stock and duplicate transfer IDs", async () => {
  const same = harness({
    ...seeded(),
    [targetPath]: { id: "roll-2", name: "رول 2", open: 5, warehouse: "1" }
  });
  await assert.rejects(() => invoke(same), /transfer_warehouses_must_differ/);
  assert.equal(same.writes.length, 0);

  const short = harness(seeded());
  await assert.rejects(() => invoke(short, { quantity: 11 }), /insufficient_roll_stock/);
  assert.equal(short.writes.length, 0);

  const duplicate = harness({
    ...seeded(),
    [movementRoot + "/tr_out_transfer-1"]: {
      id: "tr_out_transfer-1", mid: "fabric-1", rid: "roll-1",
      t: "out", q: 1, ts: date.timestamp, d: date.day
    }
  });
  await assert.rejects(() => invoke(duplicate), /transfer_id_already_used/);
  assert.equal(duplicate.writes.length, 0);
});

test("transfer fails closed for cost/stock mismatch and non-manager sessions", async () => {
  const mismatch = harness({
    ...seeded(),
    [costPath]: { materialId: "fabric-1", rolls: {
      "roll-1": { quantity: 9, remainingCostValue: 18, averageUnitCost: 2, revision: 1 },
      "roll-2": { quantity: 5, remainingCostValue: 15, averageUnitCost: 3, revision: 1 }
    } }
  });
  await assert.rejects(() => invoke(mismatch), /transfer_cost_stock_balance_mismatch/);
  assert.equal(mismatch.writes.length, 0);

  assert.throws(() => createDeployedSchemaWarehouseTransfer(
    harness(seeded()).api, {}, { ...session, role: "employee" }
  ), /verified_active_store_manager_required/);
});
