import test from "node:test";
import assert from "node:assert/strict";
import { planProductionStockPurchase } from "../src/stores-production-stock-purchase-plan.mjs";

const date = { day: "2026-12-31", timestamp: 1798700000000 };

test("new roll starts at zero and purchase is recorded exactly once as inbound movement", () => {
  const plan = planProductionStockPurchase({
    purchaseId: "p-1", supplier: "Bibtex", date,
    lines: [{ materialId: "m-1", rollId: "r-1", rollName: "رول 1", name: "لاتينا/5",
      quantity: 10, unitCost: 4.65, warehouse: "2", rollExists: false, currentAvailable: 0 }]
  });
  assert.deepEqual(plan.newRolls[0], {
    materialId: "m-1", roll: { id: "r-1", name: "رول 1", open: 0, warehouse: "2" }
  });
  assert.deepEqual(plan.movements[0], {
    id: "purchase_p-1_0", mid: "m-1", rid: "r-1", t: "in",
    q: 10, ts: date.timestamp, d: date.day
  });
  assert.equal(plan.costs["m-1"]["r-1"].quantity, 10);
  assert.equal(plan.costs["m-1"]["r-1"].remainingCostValue, 46.5);
});

test("replenishing an existing roll applies weighted average and preserves its warehouse", () => {
  const plan = planProductionStockPurchase({
    purchaseId: "p-2", date,
    lines: [{ materialId: "m-1", rollId: "r-1", name: "لاتينا/5",
      quantity: 4, unitCost: 1.5, warehouse: "2", rollExists: true,
      currentWarehouse: "2", currentAvailable: 10,
      currentCost: { quantity: 10, remainingCostValue: 20, averageUnitCost: 2, revision: 3 } }]
  });
  assert.equal(plan.newRolls.length, 0);
  assert.equal(plan.costs["m-1"]["r-1"].quantity, 14);
  assert.equal(plan.costs["m-1"]["r-1"].remainingCostValue, 26);
  assert.equal(plan.costs["m-1"]["r-1"].averageUnitCost, 1.8571);
  assert.equal(plan.costs["m-1"]["r-1"].revision, 4);
  assert.equal(plan.movements[0].q, 4);
});

test("rejects cost/balance mismatch, warehouse changes, duplicate rolls and malformed quantities", () => {
  const base = { materialId: "m", rollId: "r", quantity: 2, unitCost: 1, warehouse: "1",
    rollExists: true, currentWarehouse: "1", currentAvailable: 5,
    currentCost: { quantity: 4, remainingCostValue: 4, averageUnitCost: 1, revision: 1 } };
  assert.throws(() => planProductionStockPurchase({ purchaseId: "p", date, lines: [base] }),
    { code: "purchase_cost_balance_mismatch" });
  assert.throws(() => planProductionStockPurchase({ purchaseId: "p", date, lines: [{ ...base,
    currentCost: { ...base.currentCost, quantity: 5 }, warehouse: "2" }] }),
    { code: "purchase_warehouse_mismatch" });
  assert.throws(() => planProductionStockPurchase({ purchaseId: "p", date, lines: [
    { ...base, currentCost: { ...base.currentCost, quantity: 5 } },
    { ...base, currentCost: { ...base.currentCost, quantity: 5 } }
  ] }), { code: "duplicate_purchase_roll_line" });
  assert.throws(() => planProductionStockPurchase({ purchaseId: "p", date,
    lines: [{ ...base, quantity: 0 }] }), { code: "invalid_purchase_quantity" });
});


test("replenishing a depleted roll restarts weighted-average cost at the new purchase price", () => {
  const plan = planProductionStockPurchase({
    purchaseId: "p-refill", date,
    lines: [{ materialId: "m-1", rollId: "r-1", name: "لاتينا/5",
      quantity: 6, unitCost: 2.25, warehouse: "1", rollExists: true,
      currentWarehouse: "1", currentAvailable: 0,
      currentCost: { quantity: 0, remainingCostValue: 0, averageUnitCost: 0, revision: 4 } }]
  });
  assert.equal(plan.newRolls.length, 0);
  assert.equal(plan.costs["m-1"]["r-1"].quantity, 6);
  assert.equal(plan.costs["m-1"]["r-1"].remainingCostValue, 13.5);
  assert.equal(plan.costs["m-1"]["r-1"].averageUnitCost, 2.25);
  assert.equal(plan.costs["m-1"]["r-1"].revision, 5);
});
