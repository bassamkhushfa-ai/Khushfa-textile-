import test from "node:test";
import assert from "node:assert/strict";
import { planStoresSalePriceEdit } from "../src/stores-sale-price-edit-plan.mjs";

const SALE = {
  saleId: "sale-1", status: "posted", kind: "wholesale", total: 40,
  lines: [
    { lineId: "1", materialId: "fabric-a", rollId: "roll-1", quantity: 5, salePrice: 4, lineTotal: 20 },
    { lineId: "2", materialId: "fabric-b", rollId: "roll-2", quantity: 4, salePrice: 5, lineTotal: 20 }
  ]
};
const input = overrides => ({
  sale: structuredClone(SALE), priceEditId: "edit-1", lineIndex: 0,
  newPrice: 6, actorUid: "employee-1", createdAt: 100, ...overrides
});

test("changes one line price and invoice total without changing line quantity or roll identity", () => {
  const plan = planStoresSalePriceEdit(input());
  assert.equal(plan.deltaTotal, 10);
  assert.equal(plan.nextTotal, 50);
  assert.deepEqual(plan.saleUpdate.priceOverrides["1"], { salePrice: 6, lineTotal: 30 });
  assert.equal(plan.priceEditDocument.previousPrice, 4);
  assert.equal(plan.priceEditDocument.newPrice, 6);
  assert.equal(plan.priceEditDocument.previousLineTotal, 20);
  assert.equal(plan.priceEditDocument.newLineTotal, 30);
  assert.equal(SALE.lines[0].quantity, 5);
  assert.equal(SALE.lines[0].rollId, "roll-1");
});

test("linked wholesale account outstanding changes by the exact invoice total delta", () => {
  const sale = {
    ...structuredClone(SALE), customerAccountId: "customer-1",
    paidAmount: 5, discountAmount: 2, outstandingAmount: 33
  };
  const plan = planStoresSalePriceEdit(input({ sale }));
  assert.equal(plan.nextTotal, 50);
  assert.equal(plan.previousOutstanding, 33);
  assert.equal(plan.nextOutstanding, 43);
  assert.equal(plan.priceEditDocument.customerAccountEntryId, "price_edit-1");
});

test("uses the last override as the next edit's previous price and line total", () => {
  const sale = {
    ...structuredClone(SALE),
    priceOverrides: { "1": { salePrice: 6, lineTotal: 30 } },
    total: 50
  };
  const plan = planStoresSalePriceEdit(input({ sale, priceEditId: "edit-2", newPrice: 7 }));
  assert.equal(plan.priceEditDocument.previousPrice, 6);
  assert.equal(plan.priceEditDocument.previousLineTotal, 30);
  assert.equal(plan.nextTotal, 55);
});

test("rejects edits to void invoices and unchanged prices", () => {
  assert.throws(() => planStoresSalePriceEdit(input({ sale: { ...structuredClone(SALE), status: "void" } })),
    error => error.code === "price_edit_requires_posted_invoice");
  assert.throws(() => planStoresSalePriceEdit(input({ newPrice: 4 })),
    error => error.code === "price_edit_no_change");
});

test("rejects invalid line indexes and invalid prices", () => {
  assert.throws(() => planStoresSalePriceEdit(input({ lineIndex: 4 })),
    error => error.code === "invalid_price_edit_line");
  assert.throws(() => planStoresSalePriceEdit(input({ newPrice: 0 })),
    error => error.code === "invalid_price_edit_amount");
});

test("rejects a revised total below the amount already paid and discounted", () => {
  const sale = {
    ...structuredClone(SALE), customerAccountId: "customer-1",
    paidAmount: 35, discountAmount: 2, outstandingAmount: 3
  };
  assert.throws(() => planStoresSalePriceEdit(input({ sale, newPrice: 1 })),
    error => error.code === "price_edit_below_paid_invoice_amount");
});

test("rejects inconsistent credit balances and malformed existing overrides", () => {
  const badBalance = {
    ...structuredClone(SALE), customerAccountId: "customer-1",
    paidAmount: 5, discountAmount: 2, outstandingAmount: 20
  };
  assert.throws(() => planStoresSalePriceEdit(input({ sale: badBalance })),
    error => error.code === "invalid_price_edit_credit_invoice_amounts");
  const badOverride = {
    ...structuredClone(SALE), priceOverrides: { "1": { salePrice: "bad", lineTotal: 30 } }
  };
  assert.throws(() => planStoresSalePriceEdit(input({ sale: badOverride })),
    error => error.code === "invalid_existing_price_override");
});

test("records no cost, profit, stock, or inventory fields in the employee-visible edit plan", () => {
  const plan = planStoresSalePriceEdit(input());
  const serialized = JSON.stringify(plan);
  for (const secret of ["grossProfit", "costOfGoods", "remainingCostValue", "rollBalances"]) {
    assert.equal(serialized.includes(secret), false);
  }
});
