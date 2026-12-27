import test from "node:test";
import assert from "node:assert/strict";
import { planLegacyPurchaseLedgerCommand } from "../src/legacy-purchase-command.mjs";

const invoice = {
  id: "p_2026_001",
  no: "PUR-100",
  supplier: "مورد الأقمشة",
  lines: [
    { mid: "mat-1", rid: "roll-1", q: "15.25", buy: "2.5", warehouse: "1", name: "بالمن 1" },
    { mid: "mat-2", rid: "roll-2", q: "8", buy: "0", warehouse: "3", name: "شيفون" }
  ]
};

test("maps the current legacy purchase invoice shape to the Firestore ledger command", () => {
  const command = planLegacyPurchaseLedgerCommand(invoice);
  assert.deepEqual(command, {
    purchaseId: "p_2026_001",
    lines: [
      { materialId: "mat-1", rollId: "roll-1", quantity: 15.25, unitCost: 2.5, warehouse: "1" },
      { materialId: "mat-2", rollId: "roll-2", quantity: 8, unitCost: 0, warehouse: "3" }
    ],
    invoiceMetadata: {
      invoiceNumber: "PUR-100",
      supplier: "مورد الأقمشة",
      invoiceDate: "",
      notes: "",
      totalCost: 38.13
    }
  });
  assert.ok(Object.isFrozen(command));
  assert.ok(Object.isFrozen(command.lines));
  assert.ok(command.lines.every(Object.isFrozen));
});

test("rejects incomplete or unsafe legacy invoice identities", () => {
  for (const purchase of [
    { ...invoice, id: "" },
    { ...invoice, id: "../escape" },
    { ...invoice, lines: [] },
    { ...invoice, lines: [{ mid: "", rid: "r", q: 1, buy: 1, warehouse: "1" }] },
    { ...invoice, lines: [{ mid: "m", rid: "r/1", q: 1, buy: 1, warehouse: "1" }] }
  ]) assert.throws(() => planLegacyPurchaseLedgerCommand(purchase));
});

test("rejects duplicate roll receipts and invalid quantities, costs, or warehouses", () => {
  const duplicate = { ...invoice, lines: [invoice.lines[0], { ...invoice.lines[0], q: "2" }] };
  assert.throws(() => planLegacyPurchaseLedgerCommand(duplicate),
    error => error.code === "duplicate_legacy_purchase_roll");
  for (const line of [
    { ...invoice.lines[0], q: "0" },
    { ...invoice.lines[0], q: "abc" },
    { ...invoice.lines[0], buy: "-1" },
    { ...invoice.lines[0], warehouse: "4" }
  ]) assert.throws(() => planLegacyPurchaseLedgerCommand({ ...invoice, lines: [line] }));
});

test("does not mutate the source invoice or line metadata", () => {
  const before = structuredClone(invoice);
  planLegacyPurchaseLedgerCommand(invoice);
  assert.deepEqual(invoice, before);
});
