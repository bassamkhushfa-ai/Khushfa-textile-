import test from "node:test";
import assert from "node:assert/strict";
import { createProductionSaleStateService } from "../src/stores-production-sale-state-firestore.mjs";

const session = { uid: "manager-1", email: "manager@example.test", emailVerified: true, role: "manager", storeId: "store-1" };
const salePath = "stores/store-1/sales/sale-1";
const financePath = "stores/store-1/privateFinanceSales/sale-1";
const rollPath = "stores/store-1/inventory/fabric-1/rolls/roll-1";
const costPath = "stores/store-1/privateFinanceInventory/fabric-1";
const seed = () => ({
  [salePath]: { id: "sale-1", no: "INV-1", ts: 456, void: false },
  [financePath]: {
    saleId: "sale-1", revenue: 20, costOfGoods: 10, grossProfit: 10,
    rollCostBreakdown: {
      "fabric-1|roll-1": {
        materialId: "fabric-1", rollId: "roll-1",
        quantity: 5, deductedCostValue: 10, unitCostAtDeduction: 2
      }
    }
  },
  [rollPath]: { id: "roll-1", name: "لفة 1", open: 12, warehouse: "1",
    available: 7, revision: 2, lastMovementId: "sale_sale-1_0" },
  [costPath]: { materialId: "fabric-1", rolls: {
    "roll-1": { quantity: 7, remainingCostValue: 14, averageUnitCost: 2, revision: 2 }
  } }
});
function harness(initial = seed()) {
  const data = new Map(Object.entries(initial)), writes = [];
  const api = {
    doc: (_db, ...parts) => ({ path: parts.join("/") }),
    serverTimestamp: () => "SERVER_TIME",
    runTransaction: async (_db, callback) => callback({
      get: async ref => ({ exists: () => data.has(ref.path), data: () => data.get(ref.path) }),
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
const args = (operationId = "op-void-1") => ({
  saleId: "sale-1", operationId, timestamp: 456, date: "2026-12-31"
});

test("void atomically restores exact stock and historical cost and writes immutable audit", async () => {
  const h = harness();
  const service = createProductionSaleStateService(h.api, {}, session);
  const result = await service.voidSale(args());
  assert.equal(result.void, true);
  assert.equal(h.data.get(salePath).void, true);
  assert.equal(h.data.get(rollPath).available, 12);
  assert.equal(h.data.get(costPath).rolls["roll-1"].quantity, 12);
  assert.equal(h.data.get(costPath).rolls["roll-1"].remainingCostValue, 24);
  assert.deepEqual(h.data.get("stores/store-1/movements/void_sale-1_op-void-1_0"), {
    id: "void_sale-1_op-void-1_0", mid: "fabric-1", rid: "roll-1",
    t: "in", q: 5, ts: 456, d: "2026-12-31",
    saleId: "sale-1", operationId: "op-void-1", reason: "sale-void"
  });
  assert.deepEqual(h.data.get("stores/store-1/saleStateOperations/op-void-1"), {
    id: "op-void-1", saleId: "sale-1", action: "void", actorUid: "manager-1",
    ts: 456, d: "2026-12-31", movementIds: ["void_sale-1_op-void-1_0"]
  });
  assert.equal(h.writes.length, 5);
});

test("restore uses a distinct operation id and re-deducts the exact original cost", async () => {
  const h = harness();
  const service = createProductionSaleStateService(h.api, {}, session);
  await service.voidSale(args("op-void"));
  const result = await service.restoreSale(args("op-restore"));
  assert.equal(result.void, false);
  assert.equal(h.data.get(salePath).void, false);
  assert.equal(h.data.get(rollPath).available, 7);
  assert.equal(h.data.get(costPath).rolls["roll-1"].remainingCostValue, 14);
  assert.equal(h.data.get("stores/store-1/movements/restore_sale-1_op-restore_0").t, "out");
  assert.ok(h.data.has("stores/store-1/saleStateOperations/op-restore"));
});

test("rejects repeated state changes, conflicting operation ids, missing finance and employee sessions", async () => {
  const h = harness();
  const service = createProductionSaleStateService(h.api, {}, session);
  await service.voidSale(args());
  await assert.rejects(service.voidSale(args("op-void-2")), { code: "store_sale_already_void" });
  await assert.rejects(service.restoreSale(args("op-void-1")), { code: "store_sale_state_operation_already_exists" });
  const missing = harness();
  missing.data.delete(financePath);
  await assert.rejects(createProductionSaleStateService(missing.api, {}, session).voidSale(args()),
    { code: "store_sale_private_finance_not_found" });
  assert.throws(() => createProductionSaleStateService(h.api, {}, { ...session, role: "employee" }),
    { code: "verified_active_store_manager_required" });
});

test("rejects movement id collisions without partial writes", async () => {
  const h = harness();
  h.data.set("stores/store-1/movements/void_sale-1_op-void-1_0", { id: "already-used" });
  const service = createProductionSaleStateService(h.api, {}, session);
  await assert.rejects(service.voidSale(args()), { code: "store_sale_state_movement_conflict" });
  assert.equal(h.writes.length, 0);
});
