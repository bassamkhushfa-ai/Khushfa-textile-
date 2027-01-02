/**
 * Manager-private weighted-average roll-cost calculations.
 * Pure planner only: callers must persist its result atomically with stock changes.
 * Quantities use 2 decimals; unit cost and remaining cost value use 4 decimals.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const round = (value, places) => {
  const scale = 10 ** places;
  return Math.round((value + Number.EPSILON) * scale) / scale;
};
const valid = (value, code, min = 0) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min) fail(code);
  return number;
};

export function planOpeningRollCost({ quantity, unitCost } = {}) {
  const qty = round(valid(quantity, "invalid_roll_cost_quantity", Number.MIN_VALUE), 2);
  const cost = round(valid(unitCost, "invalid_roll_unit_cost"), 4);
  if (qty <= 0) fail("invalid_roll_cost_quantity");
  return Object.freeze({
    quantity: qty,
    remainingCostValue: round(qty * cost, 4),
    averageUnitCost: cost,
    revision: 1
  });
}

export function planWeightedAveragePurchase(current, { quantity, unitCost } = {}) {
  if (!current || !Number.isSafeInteger(current.revision) || current.revision < 1) {
    fail("invalid_roll_cost_state");
  }
  const oldQuantity = round(valid(current.quantity, "invalid_roll_cost_state"), 2);
  const oldValue = round(valid(current.remainingCostValue, "invalid_roll_cost_state"), 4);
  const qty = round(valid(quantity, "invalid_roll_cost_quantity", Number.MIN_VALUE), 2);
  const cost = round(valid(unitCost, "invalid_roll_unit_cost"), 4);
  if (oldQuantity <= 0 || qty <= 0 || oldValue < 0) fail("invalid_roll_cost_state");
  const nextQuantity = round(oldQuantity + qty, 2);
  const nextValue = round(oldValue + qty * cost, 4);
  return Object.freeze({
    quantity: nextQuantity,
    remainingCostValue: nextValue,
    averageUnitCost: round(nextValue / nextQuantity, 4),
    revision: current.revision + 1
  });
}

export function planRollCostDeduction(current, quantity) {
  if (!current || !Number.isSafeInteger(current.revision) || current.revision < 1) {
    fail("invalid_roll_cost_state");
  }
  const oldQuantity = round(valid(current.quantity, "invalid_roll_cost_state"), 2);
  const oldValue = round(valid(current.remainingCostValue, "invalid_roll_cost_state"), 4);
  const qty = round(valid(quantity, "invalid_roll_cost_quantity", Number.MIN_VALUE), 2);
  if (oldQuantity <= 0 || qty <= 0 || qty > oldQuantity + 0.0001) {
    fail("insufficient_roll_cost_quantity");
  }
  const average = round(oldValue / oldQuantity, 4);
  const nextQuantity = Math.max(0, round(oldQuantity - qty, 2));
  const nextValue = nextQuantity === 0 ? 0 : Math.max(0, round(oldValue - average * qty, 4));
  return Object.freeze({
    quantity: nextQuantity,
    remainingCostValue: nextValue,
    averageUnitCost: nextQuantity === 0 ? 0 : round(nextValue / nextQuantity, 4),
    deductedCostValue: round(oldValue - nextValue, 4),
    unitCostAtDeduction: average,
    revision: current.revision + 1
  });
}

/**
 * Positive manual stock-in requires an explicit unitCost.
 * Negative adjustments/outbound movements deduct at current weighted average.
 */
export function planManualRollCostMovement(current, { type, quantity, unitCost } = {}) {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty === 0) fail("invalid_roll_cost_quantity");
  if (type === "in" || (type === "adj" && qty > 0)) {
    if (unitCost === undefined || unitCost === null || String(unitCost).trim() === "") {
      fail("manual_stock_in_requires_unit_cost");
    }
    return planWeightedAveragePurchase(current, { quantity: qty, unitCost });
  }
  if (type === "out" && qty < 0) fail("invalid_roll_cost_quantity");
  if (type === "out" || (type === "adj" && qty < 0)) {
    return planRollCostDeduction(current, Math.abs(qty));
  }
  fail("invalid_roll_cost_movement");
}

/** Transfers proportional cost value with the quantity between two roll identities. */
export function planRollCostTransfer(source, target, quantity) {
  const sourceAfter = planRollCostDeduction(source, quantity);
  if (!target || !Number.isSafeInteger(target.revision) || target.revision < 1) {
    fail("invalid_roll_cost_state");
  }
  const movedValue = sourceAfter.deductedCostValue;
  const targetQuantity = round(valid(target.quantity, "invalid_roll_cost_state"), 2);
  const targetValue = round(valid(target.remainingCostValue, "invalid_roll_cost_state"), 4);
  const nextQuantity = round(targetQuantity + Number(quantity), 2);
  const nextValue = round(targetValue + movedValue, 4);
  return Object.freeze({
    source: sourceAfter,
    target: Object.freeze({
      quantity: nextQuantity,
      remainingCostValue: nextValue,
      averageUnitCost: nextQuantity ? round(nextValue / nextQuantity, 4) : 0,
      revision: target.revision + 1
    }),
    transferredCostValue: movedValue
  });
}
