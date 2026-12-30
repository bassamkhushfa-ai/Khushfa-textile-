import test from "node:test";
import assert from "node:assert/strict";
import { planStoresSale, allocateStoresSaleLines } from "../src/stores-sale-plan.mjs";

const balances = {
  "m1|r1": { available: 10, revision: 3 },
  "m2|r2": { available: 5, revision: 8 }
};
const costs = {
  "m1|r1": { materialId: "m1", rollId: "r1", quantity: 10, remainingCostValue: 20, averageUnitCost: 2, revision: 2 },
  "m2|r2": { materialId: "m2", rollId: "r2", quantity: 5, remainingCostValue: 25, averageUnitCost: 5, revision: 4 }
};
const base = {
  saleId: "sale_12345678", kind: "retail", actorUid: "manager1", createdAt: 123,
  customerName: "عميل", balances, costs,
  lines: [
    { materialId: "m1", rollId: "r1", quantity: 2, salePrice: 8 },
    { materialId: "m2", rollId: "r2", quantity: 1.5, salePrice: 12 }
  ]
};

test("plans public invoice, stock deductions and private weighted-average cost together", () => {
  const plan = planStoresSale(base);
  assert.equal(plan.saleDocument.total, 34);
  assert.equal(plan.saleDocument.status, "posted");
  assert.deepEqual(plan.stockUpdates.map(x => [x.key, x.nextAvailable, x.nextRevision]), [
    ["m1|r1", 8, 4], ["m2|r2", 3.5, 9]
  ]);
  assert.deepEqual(plan.costUpdates.map(x => [x.key, x.quantity, x.deductedCostValue, x.revision]), [
    ["m1|r1", 8, 4, 3], ["m2|r2", 3.5, 7.5, 5]
  ]);
  assert.equal(plan.privateFinanceDocument.costOfGoods, 11.5);
  assert.equal(plan.privateFinanceDocument.grossProfit, 22.5);
  assert.equal(Object.hasOwn(plan.saleDocument.lines[0], "unitCost"), false);
  assert.equal(Object.hasOwn(plan.saleDocument.lines[0], "profit"), false);
});

test("aggregates repeated roll lines for stock and cost but preserves invoice lines", () => {
  const plan = planStoresSale({
    ...base,
    lines: [
      { materialId: "m1", rollId: "r1", quantity: 2, salePrice: 8 },
      { materialId: "m1", rollId: "r1", quantity: 3, salePrice: 9 }
    ]
  });
  assert.equal(plan.saleDocument.lines.length, 2);
  assert.equal(plan.stockUpdates.length, 1);
  assert.equal(plan.stockUpdates[0].quantity, 5);
  assert.equal(plan.costUpdates.length, 1);
  assert.equal(plan.costUpdates[0].quantity, 5);
});

test("rejects oversell, absent cost and mismatched cost quantity", () => {
  assert.throws(() => planStoresSale({
    ...base, lines: [{ materialId: "m1", rollId: "r1", quantity: 11, salePrice: 8 }]
  }), { code: "insufficient_roll_stock" });
  assert.throws(() => planStoresSale({ ...base, costs: {} }), {
    code: "store_sale_roll_cost_missing_or_mismatched"
  });
  assert.throws(() => planStoresSale({
    ...base, costs: { ...costs, "m1|r1": { ...costs["m1|r1"], quantity: 9 } }
  }), { code: "store_sale_roll_cost_missing_or_mismatched" });
});

test("fails closed for malformed sale identity, date, lines and price", () => {
  assert.throws(() => planStoresSale({ ...base, saleId: "bad/id" }), { code: "invalid_store_sale_id" });
  assert.throws(() => planStoresSale({ ...base, createdAt: -1 }), { code: "invalid_store_sale_date" });
  assert.throws(() => planStoresSale({ ...base, lines: [] }), { code: "invalid_store_sale_lines" });
  assert.throws(() => planStoresSale({
    ...base, lines: [{ materialId: "m1", rollId: "r1", quantity: 1, salePrice: 0 }]
  }), { code: "invalid_store_sale_line_amount" });
});


test("allocates sale quantity from the smallest available roll first", () => {
  const lines = allocateStoresSaleLines({
    materialId: "fabric-a", quantity: 13, salePrice: 9.5,
    rolls: [
      { rollId: "large", available: 20, revision: 2 },
      { rollId: "small", available: 4, revision: 1 },
      { rollId: "medium", available: 9, revision: 5 }
    ]
  });
  assert.deepEqual(lines, [
    { materialId: "fabric-a", rollId: "small", quantity: 4, salePrice: 9.5 },
    { materialId: "fabric-a", rollId: "medium", quantity: 9, salePrice: 9.5 }
  ]);
});

test("allocation uses stable roll ID order for equal quantities and rejects oversell", () => {
  const lines = allocateStoresSaleLines({
    materialId: "fabric-a", quantity: 3, salePrice: 2,
    rolls: [
      { rollId: "b", available: 5, revision: 1 },
      { rollId: "a", available: 5, revision: 2 }
    ]
  });
  assert.deepEqual(lines.map(line => line.rollId), ["a"]);
  assert.throws(() => allocateStoresSaleLines({
    materialId: "fabric-a", quantity: 11, salePrice: 2,
    rolls: [{ rollId: "a", available: 5, revision: 1 }]
  }), { code: "insufficient_material_stock" });
});
