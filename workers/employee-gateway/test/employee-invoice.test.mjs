import test from "node:test";
import assert from "node:assert/strict";
import { buildLegacyInvoiceRecord, prepareEmployeeInvoice } from "../src/employee-invoice.mjs";
import { buildLegacyStockProjection } from "../src/legacy-stock.mjs";

const materials = [
  { id: "m1", name: "Fabric A", num: "1", ws: "4", rt: "5", buy: "2.5", rolls: [{ id: "r1", name: "Roll 1", warehouse: "1", open: "20", buy: "2.4" }] },
  { id: "m2", name: "Fabric B", num: "2", ws: "6", rt: "7", buy: "3.5", rolls: [{ id: "r2", name: "Roll 2", warehouse: "2", open: "20", buy: "3.4" }] },
  { id: "m3", name: "Fabric C", num: "3", ws: "8", rt: "9", buy: "4.5", rolls: [{ id: "r3", name: "Roll 3", warehouse: "3", open: "20", buy: "4.4" }] }
];
const stock = buildLegacyStockProjection({ stk: materials, mov: [], sal: [] });
const baseSale = overrides => ({
  idempotencyKey: "invoice_0001", saleNo: "101", date: "2026-12-23",
  kind: "ws", customerName: "", customerAccountKey: "", phone: "",
  note: "", discount: 0, paid: 1200,
  lines: [{ itemId: "m1", rollId: "r1", quantity: 2, unitPrice: 600 }],
  ...overrides
});
const prepare = (sale, options = {}) => prepareEmployeeInvoice({
  sale, materials, stockProjection: stock, exchangeRate: 150,
  actorUid: "employee_1", ...options
});

test("accepts a three-line cash invoice spanning all three warehouses", () => {
  const result = prepare(baseSale({ lines: [
    { itemId: "m1", rollId: "r1", quantity: 2, unitPrice: 600 },
    { itemId: "m2", rollId: "r2", quantity: 3, unitPrice: 900 },
    { itemId: "m3", rollId: "r3", quantity: 1, unitPrice: 1200 }
  ], paid: 5100 }));
  assert.equal(result.lines.length, 3);
  assert.equal(result.warehouseCount, 3);
  assert.equal(result.total, 5100);
  assert.equal(result.remaining, 0);
});

test("accepts four cash lines and aggregates repeated deductions for the same roll", () => {
  const result = prepare(baseSale({ lines: [
    { itemId: "m1", rollId: "r1", quantity: 1, unitPrice: 600 },
    { itemId: "m1", rollId: "r1", quantity: 2, unitPrice: 600 },
    { itemId: "m2", rollId: "r2", quantity: 1, unitPrice: 900 },
    { itemId: "m3", rollId: "r3", quantity: 1, unitPrice: 1200 }
  ], paid: 3900 }));
  assert.equal(result.lines.length, 4);
  assert.equal(result.deductions.find(x => x.rollId === "r1").quantity, 3);
});

test("rejects unpaid and partially paid invoices even when a registered account is supplied", () => {
  assert.throws(() => prepare(baseSale({ paid: 0 })), { code: "cash_payment_required" });
  assert.throws(() => prepare(baseSale({ paid: 300, customerAccountKey: "cust_1" })), { code: "cash_payment_required" });
});

test("rejects credit-account linkage even when the invoice is fully paid", () => {
  assert.throws(() => prepare(baseSale({ customerAccountKey: "cust_1", paid: 1200 })), { code: "credit_not_supported" });
});

test("rejects stale price, blank catalog price, and insufficient stock", () => {
  assert.throws(() => prepare(baseSale({ lines: [{ itemId: "m1", rollId: "r1", quantity: 2, unitPrice: 601 }] })), { code: "sale_price_mismatch" });
  const noPrice = materials.map(item => item.id === "m1" ? { ...item, ws: "", rt: "" } : item);
  assert.throws(() => prepare(baseSale({}), { materials: noPrice }), { code: "catalog_sale_price_missing" });
  assert.throws(() => prepare(baseSale({ lines: [{ itemId: "m1", rollId: "r1", quantity: 25, unitPrice: 600 }] })), { code: "insufficient_stock" });
});

test("legacy invoice stores cost server-side while employee response exposes no cost fields", () => {
  const prepared = prepare(baseSale({}));
  const legacy = buildLegacyInvoiceRecord(prepared, materials);
  assert.equal(legacy.lines[0].c, "2.4");
  assert.equal(legacy.accountFxRate, "150");
  const serialized = JSON.stringify(prepared.safeResponse);
  for (const forbidden of ["buy", "cost", "profit", "margin", "\"c\""]) assert.equal(serialized.includes(forbidden), false);
});

test("rejects invalid invoice arithmetic", () => {
  assert.throws(() => prepare(baseSale({ discount: 9999 })), { code: "discount_exceeds_gross" });
  assert.throws(() => prepare(baseSale({ paid: 9999 })), { code: "paid_exceeds_total" });
});

test("rounds the invoice gross once after summing all unrounded line products", () => {
  const result = prepare(baseSale({ paid: 0.01, lines: [
    { itemId: "m1", rollId: "r1", quantity: 0.00001, unitPrice: 600 },
    { itemId: "m1", rollId: "r1", quantity: 0.00001, unitPrice: 600 }
  ] }));
  assert.equal(result.total, 0.01);
});

test("does not require or trust an employee-supplied invoice number", () => {
  const sale = baseSale({});
  delete sale.saleNo;
  const result = prepare(sale);
  assert.equal(result.saleNo, "");
  assert.equal(Object.prototype.hasOwnProperty.call(result.safeResponse, "saleNo"), false);
});


test("rejects numeric values with trailing text instead of partially parsing them", () => {
  assert.throws(() => prepare(baseSale({ lines: [
    { itemId: "m1", rollId: "r1", quantity: "2meters", unitPrice: 600 }
  ] })), { code: "invalid_quantity" });
  assert.throws(() => prepare(baseSale({ lines: [
    { itemId: "m1", rollId: "r1", quantity: 2, unitPrice: "600SYP" }
  ] })), { code: "invalid_unit_price" });
  assert.throws(() => prepare(baseSale({ paid: "1200cash" })), { code: "invalid_paid" });
  assert.throws(() => prepare(baseSale({}), { exchangeRate: "150rate" }), { code: "workspace_exchange_rate_missing" });
  const malformedPrices = materials.map(item => item.id === "m1" ? { ...item, ws: "4usd", rt: "5usd" } : item);
  assert.throws(() => prepare(baseSale({}), { materials: malformedPrices }), { code: "catalog_sale_price_missing" });
});

test("rejects hexadecimal and other non-decimal numeric forms", () => {
  assert.throws(() => prepare(baseSale({ lines: [
    { itemId: "m1", rollId: "r1", quantity: "0x2", unitPrice: 600 }
  ] })), { code: "invalid_quantity" });
  assert.throws(() => prepare(baseSale({ lines: [
    { itemId: "m1", rollId: "r1", quantity: 2, unitPrice: "0x258" }
  ] })), { code: "invalid_unit_price" });
  assert.throws(() => prepare(baseSale({ paid: "0x4b0" })), { code: "invalid_paid" });
  assert.throws(() => prepare(baseSale({}), { exchangeRate: "0x96" }), { code: "workspace_exchange_rate_missing" });
  const hexadecimalPrices = materials.map(item => item.id === "m1" ? { ...item, ws: "0x4", rt: "0x5" } : item);
  assert.throws(() => prepare(baseSale({}), { materials: hexadecimalPrices }), { code: "catalog_sale_price_missing" });
});

test("accepts Arabic-Indic quantity, unit price, paid amount and exchange rate digits", () => {
  const sale = baseSale({ paid: "١٢٠٠", lines: [{ itemId: "m1", rollId: "r1", quantity: "٢", unitPrice: "٦٠٠" }] });
  const result = prepareEmployeeInvoice({ sale, materials, stockProjection: stock, exchangeRate: "١٥٠", actorUid: "employee_1" });
  assert.equal(result.lines[0].quantity, 2);
  assert.equal(result.total, 1200);
});
