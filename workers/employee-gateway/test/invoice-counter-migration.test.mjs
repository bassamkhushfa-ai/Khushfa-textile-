import test from "node:test";
import assert from "node:assert/strict";
import { deriveNextInvoiceNumber } from "../src/invoice-counter-migration.mjs";

test("derives the next invoice number from the maximum legacy invoice", () => {
  const result = deriveNextInvoiceNumber([
    { id: "s1", no: "2", lines: [{ mid: "m1" }] },
    { id: "s2", no: "19", lines: [{ mid: "m1" }] },
    { id: "s3", no: "7", lines: [{ mid: "m1" }], void: true }
  ]);
  assert.deepEqual(result, { nextInvoiceNumber: 20, invoiceCount: 3, maximumInvoiceNumber: 19 });
});

test("ignores known customer account ledger events in the shared collection", () => {
  const result = deriveNextInvoiceNumber([
    { id: "account", type: "customerAccount", cust: "Customer" },
    { id: "opening", type: "customerOpeningBalance", amount: "20" },
    { id: "payment", type: "customerPayment", amount: "5" },
    { id: "deleted", type: "customerAccountDeleted" },
    { id: "sale", no: "8", lines: [{ mid: "m1" }] }
  ]);
  assert.equal(result.nextInvoiceNumber, 9);
  assert.equal(result.invoiceCount, 1);
});

test("starts at one when there are no invoices and only known ledger events", () => {
  assert.deepEqual(deriveNextInvoiceNumber([
    { type: "customerAccount", cust: "Customer" }
  ]), { nextInvoiceNumber: 1, invoiceCount: 0, maximumInvoiceNumber: 0 });
});

test("fails closed on unknown records or invoice shapes", () => {
  for (const records of [
    [{ id: "unknown", type: "unexpected" }],
    [{ id: "sale", lines: [], no: "1" }],
    [{ id: "sale", lines: [{ mid: "m1" }] }]
  ]) {
    assert.throws(() => deriveNextInvoiceNumber(records), error =>
      ["legacy_invoice_record_ambiguous", "legacy_invoice_number_ambiguous"].includes(error.code));
  }
});

test("fails closed on malformed and zero invoice numbers", () => {
  for (const no of ["", "12x", "0", "-1"]) {
    assert.throws(() => deriveNextInvoiceNumber([{ id: "sale", no, lines: [{ mid: "m1" }] }]), { code: "legacy_invoice_number_ambiguous" });
  }
  assert.throws(() => deriveNextInvoiceNumber([{ id: "sale", no: String(Number.MAX_SAFE_INTEGER), lines: [{ mid: "m1" }] }]), { code: "legacy_invoice_counter_exhausted" });
});
test("rejects an oversized scan instead of deriving from a partial collection", () => {
  assert.throws(() => deriveNextInvoiceNumber([
    { id: "sale", no: "1", lines: [{ mid: "m1" }] },
    { id: "sale2", no: "2", lines: [{ mid: "m1" }] }
  ], { maxRecords: 1 }), { code: "legacy_invoice_scan_limit" });
});
