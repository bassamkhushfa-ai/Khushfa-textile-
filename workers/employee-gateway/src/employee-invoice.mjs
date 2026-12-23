/**
 * Pure employee invoice validator/planner.
 * Input is untrusted employee data; output contains no purchase-cost fields.
 */
function fail(code) { throw Object.assign(new Error(code), { code }); }
function text(value) { return String(value == null ? "" : value).trim(); }
function number(value, code, allowZero = true) {
  const normalized = String(value == null ? "" : value).trim()
    .replace(/[٠-٩۰-۹]/g, digit => {
      const codePoint = digit.charCodeAt(0);
      return String(codePoint >= 0x06f0 ? codePoint - 0x06f0 : codePoint - 0x0660);
    })
    .replace(/[٬,\\s]/g, "").replace(/٫/g, ".");
  const n = Number.parseFloat(normalized);
  if (!Number.isFinite(n) || (allowZero ? n < 0 : n <= 0)) fail(code);
  return n;
}
function round2(value) { return Math.round(value * 100) / 100; }
function cleanId(value, code) { const id = text(value); if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) fail(code); return id; }
function salePriceUsd(item, kind) {
  const primary = Number.parseFloat(item[kind === "ws" ? "ws" : "rt"]);
  const fallback = Number.parseFloat(item[kind === "ws" ? "rt" : "ws"]);
  if (Number.isFinite(primary) && primary > 0) return primary;
  if (Number.isFinite(fallback) && fallback > 0) return fallback;
  fail("catalog_sale_price_missing");
}
export function prepareEmployeeInvoice({ sale, materials, stockProjection, customerAccounts, exchangeRate, actorUid }) {
  if (!sale || typeof sale !== "object") fail("invalid_sale");
  const saleId = cleanId(sale.idempotencyKey || sale.id, "invalid_idempotency_key");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(saleId)) fail("invalid_idempotency_key");
  const saleNo = text(sale.saleNo), date = text(sale.date), kind = sale.kind;
  if (!date) fail("invalid_sale_date");
  if (kind !== "ws" && kind !== "rt") fail("invalid_sale_kind");
  const uid = text(actorUid);
  if (!uid) fail("invalid_actor");
  const rate = number(exchangeRate, "workspace_exchange_rate_missing", false);
  const sourceLines = Array.isArray(sale.lines) ? sale.lines : [];
  if (sourceLines.length < 1 || sourceLines.length > 4) fail("invoice_line_limit_exceeded");
  const itemById = new Map((Array.isArray(materials) ? materials : []).filter(Boolean).map(item => [String(item.id), item]));
  const rollByKey = new Map((stockProjection?.rolls || []).map(roll => [String(roll.itemId) + "|" + String(roll.rollId), roll]));
  const accountByKey = new Map((Array.isArray(customerAccounts) ? customerAccounts : []).map(account => {
    const key = String(typeof account === "string" ? account : account.key);
    return [key, typeof account === "string" ? { key, name: "", phone: "" } : account];
  }));
  const deductions = new Map(), lines = [];
  let gross = 0;
  for (const line of sourceLines) {
    if (!line || typeof line !== "object" || line.external) fail("external_line_not_supported");
    const itemId = cleanId(line.itemId, "invalid_item_id"), rollId = cleanId(line.rollId, "invalid_roll_id");
    const item = itemById.get(itemId);
    if (!item || item.external) fail("inventory_item_missing");
    const roll = (Array.isArray(item.rolls) ? item.rolls : []).find(entry => entry && String(entry.id) === rollId);
    if (!roll) fail("inventory_roll_missing");
    const projected = rollByKey.get(itemId + "|" + rollId);
    if (!projected) fail("inventory_roll_missing");
    const warehouse = String(roll.warehouse || item.warehouse || "1");
    if (!["1", "2", "3"].includes(warehouse) || String(projected.warehouse) !== warehouse) fail("invalid_roll_warehouse");
    const quantity = number(line.quantity, "invalid_quantity", false), unitPrice = number(line.unitPrice, "invalid_unit_price", false);
    const expectedPrice = round2(salePriceUsd(item, kind) * rate);
    if (Math.abs(unitPrice - expectedPrice) > 0.01) fail("sale_price_mismatch");
    const lineTotal = quantity * unitPrice;
    if (line.lineTotal != null && Math.abs(number(line.lineTotal, "invalid_line_total") - round2(lineTotal)) > 0.01) fail("line_total_mismatch");
    const key = itemId + "|" + rollId, prior = deductions.get(key) || { itemId, rollId, warehouse, quantity: 0 };
    prior.quantity += quantity;
    deductions.set(key, prior);
    lines.push({ itemId, rollId, itemName: text(item.name), itemNumber: text(item.num), rollName: text(roll.name), warehouse, quantity, unitPrice, lineTotal });
    gross += lineTotal;
  }
  const deductionRows = [...deductions.values()], warehouseCount = new Set(deductionRows.map(row => row.warehouse)).size;
  if (warehouseCount > 3) fail("invoice_warehouse_limit_exceeded");
  for (const deduction of deductionRows) {
    const projected = rollByKey.get(deduction.itemId + "|" + deduction.rollId);
    if (!projected || projected.quantity + 0.0001 < deduction.quantity) fail("insufficient_stock");
  }
  const discount = number(sale.discount == null ? 0 : sale.discount, "invalid_discount");
  const paid = number(sale.paid == null ? 0 : sale.paid, "invalid_paid");
  if (discount > gross + 0.0001) fail("discount_exceeds_gross");
  const total = round2(gross - discount);
  if (paid > total + 0.0001) fail("paid_exceeds_total");
  const remaining = round2(total - paid), customerKey = text(sale.customerAccountKey);
  let customerName = text(sale.customerName), phone = text(sale.phone);
  if (remaining > 0.0001) {
    const account = accountByKey.get(customerKey);
    if (!customerKey || !account) fail("registered_credit_account_required");
    if (!text(account.name)) fail("customer_account_identity_missing");
    customerName = text(account.name);
    phone = text(account.phone);
  }
  const safeResponse = { saleId, total, paid, remaining, lineCount: lines.length, warehouseCount, status: "validated" };
  return Object.freeze({
    saleId, saleNo, date, kind, actorUid: uid, rate, customerName, customerKey, phone,
    note: text(sale.note), gross, discount, paid, total, remaining, lines,
    deductions: deductionRows, warehouseCount, safeResponse
  });
}
export function buildLegacyInvoiceRecord(prepared, materials) {
  if (!prepared || !Array.isArray(prepared.lines)) fail("prepared_invoice_required");
  const itemById = new Map((Array.isArray(materials) ? materials : []).filter(Boolean).map(item => [String(item.id), item]));
  const lines = prepared.lines.map(line => {
    const item = itemById.get(line.itemId), roll = item && (item.rolls || []).find(entry => entry && String(entry.id) === line.rollId);
    if (!item || !roll) fail("inventory_reference_changed");
    const unitCost = roll.buy != null && String(roll.buy) !== "" ? roll.buy : item.buy;
    return { mid: line.itemId, rid: line.rollId, name: line.itemName, num: line.itemNumber, roll: line.rollName, external: false, q: String(line.quantity), p: String(line.unitPrice), c: unitCost == null ? "" : String(unitCost) };
  });
  return {
    id: prepared.saleId, no: prepared.saleNo, d: prepared.date,
    cust: prepared.customerName, phone: prepared.phone, kind: prepared.kind,
    disc: String(prepared.discount), paid: String(prepared.paid), note: prepared.note,
    void: false, accountFxRate: String(prepared.rate), lines
  };
}
