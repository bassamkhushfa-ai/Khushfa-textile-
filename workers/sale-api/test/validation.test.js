import test from "node:test";
import assert from "node:assert/strict";
import { validateSaleRequest, validateCatalogPrices, validateRollOwnership } from "../src/index.js";

function valid() {
  return {
    workspaceId: "khushfa-main",
    idempotencyKey: "invoice_test_001",
    saleNo: "1042",
    date: "2026-12-23",
    customer: "Test customer",
    phone: "12345",
    kind: "ws",
    note: "invoice note",
    paid: 20,
    gross: 70,
    discount: 5,
    total: 65,
    lines: [
      { itemId: "fabric_a", rollId: "roll_1", partitionId: "warehouse_1", quantity: 2, price: 10 },
      { itemId: "fabric_a", rollId: "roll_1", partitionId: "warehouse_1", quantity: 1, price: 10 },
      { itemId: "fabric_b", rollId: "roll_2", partitionId: "warehouse_1", quantity: 3, price: 10 },
      { itemId: "fabric_c", rollId: "roll_3", partitionId: "warehouse_2", quantity: 1, price: 10 }
    ],
    deductions: [
      { partitionId: "warehouse_1", rollId: "roll_1", quantity: 3 },
      { partitionId: "warehouse_1", rollId: "roll_2", quantity: 3 },
      { partitionId: "warehouse_2", rollId: "roll_3", quantity: 1 }
    ]
  };
}

test("accepts four invoice lines across two warehouses with aggregated roll deductions", () => {
  const sale = validateSaleRequest(valid());
  assert.equal(sale.lines.length, 4);
  assert.equal(sale.deductions.length, 3);
  assert.equal(sale.total, 65);
});

test("retains only bounded invoice metadata and rejects an invalid sale kind", () => {
  const sale = validateSaleRequest(valid());
  assert.equal(sale.customer, "Test customer");
  assert.equal(sale.phone, "12345");
  assert.equal(sale.kind, "ws");
  assert.equal(sale.paid, 20);
  assert.throws(() => validateSaleRequest({ ...valid(), kind: "manager" }), { code: "invalid_sale_kind" });
  assert.throws(() => validateSaleRequest({ ...valid(), customer: "x".repeat(201) }), { code: "invalid_customer" });
});

test("rejects a gross total that does not equal line quantity times price", () => {
  const sale = valid();
  sale.gross = 71;
  sale.total = 66;
  assert.throws(() => validateSaleRequest(sale), { code: "gross_mismatch" });
});

test("rejects a discount greater than gross", () => {
  const sale = valid();
  sale.discount = 71;
  sale.total = 0;
  assert.throws(() => validateSaleRequest(sale), { code: "totals_mismatch" });
});

test("rejects a stock deduction that differs from the invoice lines", () => {
  const sale = valid();
  sale.deductions[0].quantity = 2;
  assert.throws(() => validateSaleRequest(sale), { code: "deductions_mismatch" });
});

test("rejects duplicate roll deductions instead of silently combining them", () => {
  const sale = valid();
  sale.deductions.push({ partitionId: "warehouse_1", rollId: "roll_1", quantity: 1 });
  assert.throws(() => validateSaleRequest(sale), { code: "duplicate_deduction" });
});

test("rejects invoices touching more than two stock partitions", () => {
  const sale = valid();
  sale.lines[2].partitionId = "warehouse_3";
  sale.lines[3].partitionId = "warehouse_4";
  sale.deductions[1].partitionId = "warehouse_3";
  sale.deductions[2].partitionId = "warehouse_4";
  sale.gross = 70;
  sale.total = 65;
  assert.throws(() => validateSaleRequest(sale), { code: "too_many_partitions" });
});

test("rejects zero and negative stock quantities", () => {
  const sale = valid();
  sale.lines[0].quantity = 0;
  assert.throws(() => validateSaleRequest(sale), { code: "invalid_quantity" });
});

test("does not carry client-supplied purchase cost or profit into the normalized sale", () => {
  const sale = valid();
  sale.purchaseCost = 999;
  sale.profit = 999;
  sale.lines[0].purchaseCost = 999;
  const normalized = validateSaleRequest(sale);
  assert.equal("purchaseCost" in normalized, false);
  assert.equal("profit" in normalized, false);
  assert.equal("purchaseCost" in normalized.lines[0], false);
});

test("catalog accepts either configured wholesale or retail sale price", () => {
  const lines = [
    { itemId: "a", price: 1800 },
    { itemId: "a", price: 2700 }
  ];
  assert.equal(validateCatalogPrices(lines, {
    a: { wholesalePrice: "12", retailPrice: "18" }
  }, 150), true);
});

test("catalog rejects an employee-invented sale price", () => {
  assert.throws(() => validateCatalogPrices(
    [{ itemId: "a", price: 2250 }],
    { a: { wholesalePrice: "12", retailPrice: "18" } }, 150
  ), { code: "sale_price_not_authorized" });
});

test("catalog rejects an item missing from the workspace inventory", () => {
  assert.throws(() => validateCatalogPrices(
    [{ itemId: "missing", price: 1800 }],
    {}, 150
  ), { code: "inventory_item_missing" });
});

test("roll must exist under the selected item and belong to the selected warehouse", () => {
  assert.equal(validateRollOwnership(
    [{ itemId: "fabric_a", rollId: "roll_1", partitionId: "p1" }],
    { "fabric_a/roll_1": { warehouse: "1" } },
    { p1: { warehouse: "1" } }
  ), true);
});

test("rejects using a roll from a different warehouse partition", () => {
  assert.throws(() => validateRollOwnership(
    [{ itemId: "fabric_a", rollId: "roll_1", partitionId: "p2" }],
    { "fabric_a/roll_1": { warehouse: "1" } },
    { p2: { warehouse: "2" } }
  ), { code: "roll_warehouse_mismatch" });
});

test("rejects a roll that does not belong to the selected item", () => {
  assert.throws(() => validateRollOwnership(
    [{ itemId: "fabric_b", rollId: "roll_1", partitionId: "p1" }],
    { "fabric_a/roll_1": { warehouse: "1" } },
    { p1: { warehouse: "1" } }
  ), { code: "inventory_roll_missing" });
});

test("catalog price validation requires a trusted positive workspace exchange rate", () => {
  assert.throws(() => validateCatalogPrices([{ itemId: "a", price: 1500 }], {
    a: { wholesalePrice: "10", retailPrice: "12" }
  }), { code: "workspace_exchange_rate_missing" });
});

test("catalog converts USD wholesale and retail prices to SYP before authorizing a sale", () => {
  assert.equal(validateCatalogPrices([
    { itemId: "a", price: 1500 },
    { itemId: "a", price: 1800 }
  ], { a: { wholesalePrice: "10", retailPrice: "12" } }, 150), true);
});
