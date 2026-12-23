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
export async function buildLegacySaleWrite(prepared, materials, { invoiceNumber, serverTimestamp, actorUid, payloadHash }) {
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
    payloadHash: payloadHash || await employeeInvoicePayloadFingerprint(prepared),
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

/** Fingerprint only the employee-editable allowlist; ignore supplied costs, FX, and invoice number. */
export async function employeeRequestFingerprint(sale) {
  function parse(value) {
    const normalized = String(value == null ? "" : value).trim()
      .replace(/[٠-٩۰-۹]/g, digit => {
        const codePoint = digit.charCodeAt(0);
        return String(codePoint >= 0x06f0 ? codePoint - 0x06f0 : codePoint - 0x0660);
      })
      .replace(/[٬,\\s]/g, "").replace(/٫/g, ".");
    const n = Number.parseFloat(normalized);
    if (!Number.isFinite(n)) throw Object.assign(new Error("invalid_request_number"), { code: "invalid_request_number" });
    return n;
  }
  if (!sale || !Array.isArray(sale.lines) || sale.lines.length < 1 || sale.lines.length > 4) {
    throw Object.assign(new Error("invalid_request_lines"), { code: "invalid_request_lines" });
  }
  const payload = {
    date: String(sale.date || "").trim(),
    kind: String(sale.kind || ""),
    customerAccountKey: String(sale.customerAccountKey || "").trim(),
    customerName: String(sale.customerName || "").trim(),
    phone: String(sale.phone || "").trim(),
    note: String(sale.note || "").trim(),
    discount: parse(sale.discount == null ? 0 : sale.discount),
    paid: parse(sale.paid == null ? 0 : sale.paid),
    lines: sale.lines.map(line => {
      if (!line || typeof line !== "object" || line.external) {
        throw Object.assign(new Error("external_line_not_supported"), { code: "external_line_not_supported" });
      }
      return {
        itemId: String(line.itemId || ""),
        rollId: String(line.rollId || ""),
        quantity: parse(line.quantity),
        unitPrice: parse(line.unitPrice)
      };
    })
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
