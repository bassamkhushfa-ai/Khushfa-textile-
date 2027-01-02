import test from "node:test";
import assert from "node:assert/strict";
import { planProductionSalePriceEdit } from "../src/stores-production-sale-price-edit-plan.mjs";
const header = { id: "sale-1", no: "105", ts: 1000, disc: 2, void: false };
const lines = [
  { id: "2", name: "بالمن/2", q: "4", p: "5" },
  { id: "1", name: "بالمن/1", q: 2, p: 3 }
];
test("plans one nested production line price edit and derives invoice totals", () => {
  const plan = planProductionSalePriceEdit({ saleHeader: header, lines, lineIndex: 1,
    newPrice: 6, priceEditId: "edit-1", at: 1700000000000 });
  assert.equal(plan.saleId, "sale-1");
  assert.equal(plan.lineId, "2");
  assert.deepEqual(plan.lineUpdate, { p: 6 });
  assert.deepEqual(plan.priceEditDocument, {
    lineIndex: 1, item: "بالمن/2", oldPrice: 5, newPrice: 6, at: 1700000000000
  });
  assert.equal(plan.previousTotal, 26);
  assert.equal(plan.total, 30);
  assert.equal(plan.deltaTotal, 4);
  assert.equal(plan.netTotal, 28);
  assert.equal(Object.hasOwn(plan, "saleUpdate"), false);
});
test("orders nested line IDs numerically like the production invoice reader", () => {
  const plan = planProductionSalePriceEdit({ saleHeader: header, lines, lineIndex: 0,
    newPrice: 4, priceEditId: "edit-2", at: 1 });
  assert.equal(plan.lineId, "1");
  assert.equal(plan.item, "بالمن/1");
  assert.equal(plan.deltaTotal, 2);
});
test("rejects void invoices, invalid indexes, no-op prices and malformed amounts", () => {
  const base = { saleHeader: header, lines, lineIndex: 0, newPrice: 4, priceEditId: "edit", at: 1 };
  assert.throws(() => planProductionSalePriceEdit({ ...base, saleHeader: { ...header, void: true } }),
    { code: "price_edit_requires_posted_invoice" });
  assert.throws(() => planProductionSalePriceEdit({ ...base, lineIndex: 2 }),
    { code: "invalid_store_sale_line_index" });
  assert.throws(() => planProductionSalePriceEdit({ ...base, newPrice: 3 }),
    { code: "store_sale_price_unchanged" });
  assert.throws(() => planProductionSalePriceEdit({ ...base, newPrice: 0 }),
    { code: "invalid_store_sale_new_price" });
  assert.throws(() => planProductionSalePriceEdit({ ...base, lines: [{ id: "1", name: "X", q: 0, p: 3 }] }),
    { code: "invalid_store_sale_line_quantity" });
});
test("rejects duplicate line IDs and discounts larger than the edited invoice total", () => {
  assert.throws(() => planProductionSalePriceEdit({ saleHeader: header,
    lines: [{ id: "1", name: "A", q: 1, p: 2 }, { id: "1", name: "B", q: 1, p: 2 }],
    lineIndex: 0, newPrice: 3, priceEditId: "edit", at: 1 }),
    { code: "duplicate_store_sale_line_id" });
  assert.throws(() => planProductionSalePriceEdit({ saleHeader: { ...header, disc: 99 },
    lines, lineIndex: 0, newPrice: 1, priceEditId: "edit", at: 1 }),
    { code: "price_edit_invalid_invoice_total" });
});

test("supports a zero-priced existing line, matching the production sale reader", () => {
  const plan = planProductionSalePriceEdit({
    saleHeader: { id: "sale-free", disc: 0, void: false },
    lines: [{ id: "1", name: "هدية", q: 1, p: 0 }],
    lineIndex: 0, newPrice: 5, priceEditId: "edit-free", at: 1
  });
  assert.equal(plan.oldPrice, 0);
  assert.equal(plan.newPrice, 5);
  assert.equal(plan.total, 5);
  assert.deepEqual(plan.lineUpdate, { p: 5 });
});
