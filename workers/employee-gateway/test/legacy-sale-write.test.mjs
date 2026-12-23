import test from "node:test";
import assert from "node:assert/strict";
import { buildLegacySaleWrite, employeeInvoicePayloadFingerprint, employeeRequestFingerprint, nextLegacyInvoiceNumber } from "../src/legacy-sale-write.mjs";
import { prepareEmployeeInvoice } from "../src/employee-invoice.mjs";
import { buildLegacyStockProjection } from "../src/legacy-stock.mjs";

const materials = [
  { id: "m1", name: "Fabric A", num: "1", ws: "4", rt: "5", buy: "2.5", rolls: [{ id: "r1", name: "Roll 1", warehouse: "1", open: "20", buy: "2.4" }] }
];
const prepared = prepareEmployeeInvoice({
  sale: { idempotencyKey: "invoice_0001", saleNo: "employee-supplied-number-is-ignored", date: "2026-12-23", kind: "ws", customerName: "Customer", customerAccountKey: "customer", phone: "123", note: "", discount: 0, paid: 1200, lines: [{ itemId: "m1", rollId: "r1", quantity: 2, unitPrice: 600 }] },
  materials, stockProjection: buildLegacyStockProjection({ stk: materials, mov: [], sal: [] }),
  customerAccounts: [{ key: "customer", name: "Customer", phone: "123" }],
  exchangeRate: 150, actorUid: "employee_1"
});

test("assigns the next invoice number from existing legacy sales, not the employee request", () => {
  assert.equal(nextLegacyInvoiceNumber([{ no: "3" }, { no: "18" }, { no: "customer account" }, { no: "12-A" }]), 19);
});

test("writes the exact Firebase sync wrapper and a separate idempotency receipt", async () => {
  const result = await buildLegacySaleWrite(prepared, materials, { invoiceNumber: 19, serverTimestamp: 1800000000000, actorUid: "employee_1" });
  assert.deepEqual(Object.keys(result.document).sort(), ["d", "del", "u"]);
  assert.equal(result.document.u, 1800000000000);
  assert.equal(result.document.del, false);
  const invoice = JSON.parse(result.document.d);
  assert.equal(invoice.no, "19");
  assert.equal(invoice.id, "emp_invoice_0001");
  assert.equal(invoice.employeeOperationId, "invoice_0001");
  assert.equal(invoice.customerKey, "customer");
  assert.equal(invoice.accountFxRate, "150");
  assert.equal(invoice.lines[0].c, "2.4");
  assert.equal(result.receipt.saleId, "emp_invoice_0001");
  assert.match(result.receipt.payloadHash, /^[a-f0-9]{64}$/);
  assert.equal(result.receipt.remaining, 0);
});

test("fingerprint is deterministic and independent of the assigned invoice number", async () => {
  const a = await employeeInvoicePayloadFingerprint(prepared);
  const b = await employeeInvoicePayloadFingerprint({ ...prepared, saleNo: "another-number" });
  assert.equal(a, b);
});

test("rejects invalid server metadata", async () => {
  await assert.rejects(() => buildLegacySaleWrite(prepared, materials, { invoiceNumber: 0, serverTimestamp: 1800000000000, actorUid: "employee_1" }), { code: "invalid_server_invoice_number" });
  await assert.rejects(() => buildLegacySaleWrite(prepared, materials, { invoiceNumber: 19, serverTimestamp: 0, actorUid: "employee_1" }), { code: "invalid_server_timestamp" });
  await assert.rejects(() => buildLegacySaleWrite(prepared, materials, { invoiceNumber: 19, serverTimestamp: 1800000000000, actorUid: "other_employee" }), { code: "invalid_actor" });
});

test("request fingerprint ignores forged cost, FX and invoice number fields", async () => {
  const request = { date: "2026-12-23", kind: "ws", customerAccountKey: "customer", customerName: "Customer", phone: "123", note: "", discount: "٠", paid: "١٢٠٠", saleNo: "99999", exchangeRate: 1, lines: [{ itemId: "m1", rollId: "r1", quantity: "٢", unitPrice: "٦٠٠", buy: "0.01", cost: 0, profit: 999 }] };
  const a = await employeeRequestFingerprint(request);
  const b = await employeeRequestFingerprint({ ...request, saleNo: "1", exchangeRate: 999, lines: [{ ...request.lines[0], buy: "999", cost: 999, profit: 0 }] });
  assert.equal(a, b);
  const changed = await employeeRequestFingerprint({ ...request, lines: [{ ...request.lines[0], quantity: "٣" }] });
  assert.notEqual(a, changed);
});
