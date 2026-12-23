/**
 * Convert the installed app's legacy sale draft to the employee gateway contract.
 * This adapter is intentionally pure: it never mutates the draft or persists data.
 */
function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function amount(value, code) {
  const normalized = String(value == null || value === "" ? 0 : value).trim()
    .replace(/[٠-٩۰-۹]/g, digit => {
      const point = digit.charCodeAt(0);
      return String(point >= 0x06f0 ? point - 0x06f0 : point - 0x0660);
    })
    .replace(/[٬,\s]/g, "")
    .replace(/٫/g, ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) fail(code);
  const n = Number(normalized);
  if (!Number.isFinite(n) || n < 0) fail(code);
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
export function buildEmployeeGatewaySale(draft, idempotencyKey) {
  if (!draft || typeof draft !== "object" || Array.isArray(draft)) fail("invalid_sale_draft");
  const key = String(idempotencyKey || "");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) fail("invalid_idempotency_key");
  if (draft.void === true || draft.customerAccountKey || draft.accountKey) fail("credit_or_void_sale_not_supported");
  // Employee access is create-only: never allow an existing legacy invoice to be edited.
  if ((draft.id != null && draft.id !== "") || (draft.no != null && draft.no !== "")) fail("existing_sale_not_supported");
  if (draft.kind !== "ws" && draft.kind !== "rt") fail("invalid_sale_kind");
  const date = String(draft.d || "").trim();
  if (!date) fail("invalid_sale_date");
  const lines = Array.isArray(draft.lines) ? draft.lines : [];
  if (lines.length < 1 || lines.length > 4) fail("invoice_line_limit_exceeded");
  const cleanLines = lines.map(line => {
    if (!line || typeof line !== "object" || line.external === true || line.awaitingAllocation === true) {
      fail("external_or_incomplete_line_not_supported");
    }
    const itemId = String(line.mid || "").trim();
    const rollId = String(line.rid || "").trim();
    if (!itemId || !rollId) fail("inventory_item_or_roll_missing");
    const quantity = amount(line.q, "invalid_quantity");
    const unitPrice = amount(line.p, "invalid_unit_price");
    if (quantity <= 0 || unitPrice <= 0) fail("invalid_quantity_or_price");
    return { itemId, rollId, quantity, unitPrice };
  });
  const discount = amount(draft.disc, "invalid_discount");
  const paid = amount(draft.paid, "invalid_paid");
  const gross = cleanLines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const total = Math.round((gross - discount + Number.EPSILON) * 100) / 100;
  if (discount > gross + 0.0001 || paid > total + 0.0001 || Math.abs(paid - total) > 0.01) {
    fail("cash_payment_required");
  }
  return Object.freeze({
    idempotencyKey: key,
    date,
    kind: draft.kind,
    customerName: String(draft.cust || "").trim(),
    phone: String(draft.phone || "").trim(),
    note: String(draft.note || "").trim(),
    discount,
    paid,
    lines: cleanLines
  });
}
