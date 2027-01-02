import test from "node:test";
import assert from "node:assert/strict";
import { planRollPurchase } from "../src/roll-stock-ledger.mjs";

const valid = {
  purchaseId: "pur-2026-001",
  lines: [
    { materialId: "mat-1", rollId: "roll-new-1", quantity: 15, unitCost: 2.5, warehouse: "1" },
    { materialId: "mat-2", rollId: "roll-new-2", quantity: 8.5, unitCost: 0, warehouse: "3" }
  ]
};

test("purchase planner creates deterministic initial balances and inbound movements", () => {
  const plan = planRollPurchase(valid);
  assert.equal(plan.purchaseId, valid.purchaseId);
  assert.equal(plan.lines.length, 2);
  assert.deepEqual(plan.lines.map(line => ({
    materialId: line.materialId, rollId: line.rollId,
    previousAvailable: line.previousAvailable, nextAvailable: line.nextAvailable,
    revision: line.revision, warehouse: line.warehouse, unitCost: line.unitCost
  })), [
    { materialId: "mat-1", rollId: "roll-new-1", previousAvailable: 0, nextAvailable: 15, revision: 1, warehouse: "1", unitCost: 2.5 },
    { materialId: "mat-2", rollId: "roll-new-2", previousAvailable: 0, nextAvailable: 8.5, revision: 1, warehouse: "3", unitCost: 0 }
  ]);
  assert.equal(plan.lines[0].movementId, "purchase_pur-2026-001_mat-1_roll-new-1");
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.lines) && Object.isFrozen(plan.lines[0]));
});

test("purchase planner preserves four-decimal unit costs consistently with opening stocktake", () => {
  const plan = planRollPurchase({
    purchaseId: "pur-cost-precision",
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 2, unitCost: 2.34567, warehouse: "1" }]
  });
  assert.equal(plan.lines[0].unitCost, 2.3457);
});

test("purchase planner rejects duplicate roll identities to prevent double receipt", () => {
  assert.throws(() => planRollPurchase({
    purchaseId: "pur-duplicate",
    lines: [
      { materialId: "mat-1", rollId: "roll-1", quantity: 4, unitCost: 1, warehouse: "1" },
      { materialId: "mat-1", rollId: "roll-1", quantity: 7, unitCost: 1, warehouse: "1" }
    ]
  }), error => error.code === "duplicate_purchase_roll");
});

test("purchase planner rejects malformed or unsafe purchase data", () => {
  for (const input of [
    { ...valid, purchaseId: "../escape" },
    { purchaseId: "empty", lines: [] },
    { purchaseId: "bad-q", lines: [{ materialId: "m", rollId: "r", quantity: 0, unitCost: 1, warehouse: "1" }] },
    { purchaseId: "bad-cost", lines: [{ materialId: "m", rollId: "r", quantity: 2, unitCost: -1, warehouse: "1" }] },
    { purchaseId: "bad-wh", lines: [{ materialId: "m", rollId: "r", quantity: 2, unitCost: 1, warehouse: "4" }] },
    { purchaseId: "bad-id", lines: [{ materialId: "m|x", rollId: "r", quantity: 2, unitCost: 1, warehouse: "1" }] }
  ]) assert.throws(() => planRollPurchase(input));
});

test("purchase planner does not mutate caller input", () => {
  const input = structuredClone(valid);
  const before = structuredClone(input);
  planRollPurchase(input);
  assert.deepEqual(input, before);
});
