import { buildLegacyInvoiceRecord } from "./employee-invoice.mjs";

function fail(code) { throw Object.assign(new Error(code), { code }); }

/** Mirror the installed application's nextNumber() rule over the full sales snapshot. */
export function nextLegacyInvoiceNumber(sales) {
  let max = 0;
  for (const sale of Array.isArray(sales) ? sales : []) {
    const number = Number.parseInt(String(sale && sale.no || ""), 10);
    if (Number.isFinite(number) && number > max) max = number;
  }
  return max + 1;
}

/**
 * Build the exact wrapper consumed by js/firebase-sync.js:
 * { u: numeric timestamp, del: false, d: JSON.stringify(legacy invoice) }.
 * Call only inside the trusted server transaction after all checks pass.
 */
export async function buildLegacySaleWrite(prepared, materials, { invoiceNumber, serverTimestamp, actorUid }) {
  const no = Number(invoiceNumber);
  const timestamp = Number(serverTimestamp);
  const uid = String(actorUid || "").trim();
  if (!Number.isSafeInteger(no) || no < 1) fail("invalid_server_invoice_number");
  if (!Number.isSafeInteger(timestamp) || timestamp < 1) fail("invalid_server_timestamp");
  if (!uid || uid !== prepared.actorUid) fail("invalid_actor");
  const invoice = buildLegacyInvoiceRecord(prepared, materials);
  invoice.id = "emp_" + prepared.saleId;
  invoice.no = String(no);
  if (prepared.customerKey) invoice.customerKey = prepared.customerKey;
  invoice.employeeActorUid = uid;
  invoice.employeeOperationId = prepared.saleId;
  const document = { u: timestamp, del: false, d: JSON.stringify(invoice) };
  const receipt = {
    operationId: prepared.saleId,
    saleId: prepared.saleId,
    invoiceNumber: String(no),
    payloadHash: await employeeInvoicePayloadFingerprint(prepared),
    actorUid: uid,
    createdAt: timestamp,
    total: prepared.total,
    paid: prepared.paid,
    remaining: prepared.remaining
  };
  return Object.freeze({ document, invoice, receipt });
}

/** Stable comparison excludes server-generated invoice number and timestamps. */
export async function employeeInvoicePayloadFingerprint(prepared) {
  const payload = {
    date: prepared.date,
    kind: prepared.kind,
    customerKey: prepared.customerKey,
    customerName: prepared.customerName,
    phone: prepared.phone,
    note: prepared.note,
    gross: prepared.gross,
    discount: prepared.discount,
    paid: prepared.paid,
    rate: prepared.rate,
    lines: prepared.lines.map(line => ({
      itemId: line.itemId, rollId: line.rollId, quantity: line.quantity,
      unitPrice: line.unitPrice, lineTotal: line.lineTotal
    }))
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
