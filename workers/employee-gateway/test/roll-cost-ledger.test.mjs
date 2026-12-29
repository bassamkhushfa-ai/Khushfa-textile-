import test from "node:test";
import assert from "node:assert/strict";
import {
  planOpeningRollCost, planWeightedAveragePurchase, planRollCostDeduction,
  planManualRollCostMovement, planRollCostTransfer
} from "../src/roll-cost-ledger.mjs";

test("opening stock records quantity, cost value and average", () => {
  assert.deepEqual(planOpeningRollCost({ quantity: 10, unitCost: 2.34567 }), {
    quantity: 10, remainingCostValue: 23.4567, averageUnitCost: 2.3457, revision: 1
  });
});

test("purchase into an existing roll uses weighted average", () => {
  const opening = planOpeningRollCost({ quantity: 10, unitCost: 2 });
  assert.deepEqual(planWeightedAveragePurchase(opening, { quantity: 10, unitCost: 3 }), {
    quantity: 20, remainingCostValue: 50, averageUnitCost: 2.5, revision: 2
  });
});

test("sale deduction reduces remaining cost at current average", () => {
  const state = planWeightedAveragePurchase(
    planOpeningRollCost({ quantity: 10, unitCost: 2 }),
    { quantity: 10, unitCost: 3 }
  );
  assert.deepEqual(planRollCostDeduction(state, 4), {
    quantity: 16, remainingCostValue: 40, averageUnitCost: 2.5,
    deductedCostValue: 10, unitCostAtDeduction: 2.5, revision: 3
  });
});

test("final deduction clears quantity and cost value exactly", () => {
  const state = planOpeningRollCost({ quantity: 2.5, unitCost: 1.2345 });
  const result = planRollCostDeduction(state, 2.5);
  assert.equal(result.quantity, 0);
  assert.equal(result.remainingCostValue, 0);
  assert.equal(result.averageUnitCost, 0);
});

test("manual positive movement requires an explicit cost", () => {
  const state = planOpeningRollCost({ quantity: 5, unitCost: 2 });
  assert.throws(() => planManualRollCostMovement(state, { type: "in", quantity: 2 }),
    { code: "manual_stock_in_requires_unit_cost" });
  assert.equal(planManualRollCostMovement(state, {
    type: "in", quantity: 2, unitCost: 4
  }).averageUnitCost, 2.5714);
});

test("negative adjustment deducts cost; insufficient stock is rejected", () => {
  const state = planOpeningRollCost({ quantity: 5, unitCost: 2 });
  assert.equal(planManualRollCostMovement(state, {
    type: "adj", quantity: -2
  }).remainingCostValue, 6);
  assert.throws(() => planRollCostDeduction(state, 6),
    { code: "insufficient_roll_cost_quantity" });
});

test("warehouse transfer preserves the source weighted cost value", () => {
  const source = planOpeningRollCost({ quantity: 10, unitCost: 2.5 });
  const target = planOpeningRollCost({ quantity: 4, unitCost: 1.5 });
  const transfer = planRollCostTransfer(source, target, 4);
  assert.equal(transfer.source.quantity, 6);
  assert.equal(transfer.target.quantity, 8);
  assert.equal(transfer.transferredCostValue, 10);
  assert.equal(transfer.target.remainingCostValue, 16);
  assert.equal(transfer.target.averageUnitCost, 2);
});

test("invalid or zero quantities and malformed states fail closed", () => {
  assert.throws(() => planOpeningRollCost({ quantity: 0, unitCost: 1 }),
    { code: "invalid_roll_cost_quantity" });
  assert.throws(() => planOpeningRollCost({ quantity: 1, unitCost: -1 }),
    { code: "invalid_roll_unit_cost" });
  assert.throws(() => planRollCostDeduction({ quantity: 2, remainingCostValue: 4, revision: 0 }, 1),
    { code: "invalid_roll_cost_state" });
});
