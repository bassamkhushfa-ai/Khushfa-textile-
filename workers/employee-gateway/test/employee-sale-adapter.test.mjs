import test from "node:test";
import assert from "node:assert/strict";
import { buildEmployeeGatewaySale } from "../../../js/employee-sale-adapter.mjs";

const base = {
  d: "2026-12-23", kind: "ws", cust: "Customer", phone: "123",
  disc: "10", paid: "190", note: "cash",
  lines: [
    { mid: "material_01", rid: "roll_0001", q: "2", p: "50", c: "12" },
    { mid: "material_02", rid: "roll_0002", q: "1", p: "100", c: "30" }
  ]
};

test("maps a multi-line legacy cash invoice to the employee gateway contract", () => {
  const result = buildEmployeeGatewaySale(base, "sale_key_0001");
  assert.equal(result.kind, "ws");
  assert.equal(result.paid, 190);
  assert.deepEqual(result.lines, [
    { itemId: "material_01", rollId: "roll_0001", quantity: 2, unitPrice: 50 },
    { itemId: "material_02", rollId: "roll_0002", quantity: 1, unitPrice: 100 }
  ]);
  assert.equal(JSON.stringify(result).includes('"c"'), false);
  assert.equal(JSON.stringify(result).includes("accountFxRate"), false);
});

test("rejects credit, external, incomplete, and unpaid invoices", () => {
  assert.throws(() => buildEmployeeGatewaySale({ ...base, accountKey: "customer" }, "sale_key_0001"), /credit_or_void/);
  assert.throws(() => buildEmployeeGatewaySale({ ...base, lines: [{ ...base.lines[0], external: true }] }, "sale_key_0001"), /external_or_incomplete/);
  assert.throws(() => buildEmployeeGatewaySale({ ...base, lines: [{ ...base.lines[0], rid: "" }] }, "sale_key_0001"), /inventory_item_or_roll_missing/);
  assert.throws(() => buildEmployeeGatewaySale({ ...base, paid: 100 }, "sale_key_0001"), /cash_payment_required/);
});

test("rejects edits to an existing invoice in employee mode", () => {
  assert.throws(() => buildEmployeeGatewaySale({ ...base, id: "saved_invoice_01" }, "sale_key_0001"), /existing_sale_not_supported/);
  assert.throws(() => buildEmployeeGatewaySale({ ...base, no: 42 }, "sale_key_0001"), /existing_sale_not_supported/);
});

test("does not mutate the legacy draft and rejects malformed keys", () => {
  const before = structuredClone(base);
  buildEmployeeGatewaySale(base, "sale_key_0001");
  assert.deepEqual(base, before);
  assert.throws(() => buildEmployeeGatewaySale(base, "bad"), /invalid_idempotency_key/);
});

test("accepts Arabic decimal digits and rejects non-decimal numeric syntax", () => {
  const localized = {
    ...base,
    disc: "١٠٫٥",
    paid: "١٨٩٫٥",
    lines: [
      { mid: "material_01", rid: "roll_0001", q: "٢", p: "٥٠", c: "12" },
      { mid: "material_02", rid: "roll_0002", q: "١", p: "١٠٠", c: "30" }
    ]
  };
  const result = buildEmployeeGatewaySale(localized, "sale_key_0001");
  assert.equal(result.discount, 10.5);
  assert.equal(result.paid, 189.5);
  assert.equal(result.lines[0].quantity, 2);
  assert.throws(() => buildEmployeeGatewaySale({
    ...base,
    lines: [{ ...base.lines[0], q: "0x10" }, base.lines[1]]
  }, "sale_key_0001"), /invalid_quantity/);
  assert.throws(() => buildEmployeeGatewaySale({
    ...base,
    lines: [{ ...base.lines[0], p: "1e2" }, base.lines[1]]
  }, "sale_key_0001"), /invalid_unit_price/);
});
