/**
 * Converts an already-normalized legacy purchase invoice into the narrow,
 * validated command accepted by the owner-only Firestore stock adapter.
 * This is a pure compatibility boundary; it performs no writes.
 */
function fail(code) { throw Object.assign(new Error(code), { code }); }

function requiredId(value, code) {
  const id = String(value ?? "");
  if (!id || id.length > 120 || id.includes("/") || id.includes("|")) fail(code);
  return id;
}

function strictNumber(value, code, { allowZero = false } = {}) {
  if (value === null || value === undefined || String(value).trim() === "") fail(code);
  const number = Number(String(value).trim().replace(/,/g, ".").replace(/٫/g, "."));
  if (!Number.isFinite(number) || (allowZero ? number < 0 : number <= 0)) fail(code);
  return Math.round((number + Number.EPSILON) * 100) / 100;
}

/**
 * Expected legacy shape: { id, lines: [{ mid, rid, q, buy, warehouse }] }.
 * Names, group labels, supplier and display-only invoice fields remain in the
 * legacy invoice; the ledger command carries only stock identity and cost data.
 */
export function planLegacyPurchaseLedgerCommand(purchase) {
  const purchaseId = requiredId(purchase?.id, "invalid_legacy_purchase_id");
  if (!Array.isArray(purchase?.lines) || !purchase.lines.length || purchase.lines.length > 100) {
    fail("invalid_legacy_purchase_lines");
  }
  const seen = new Set();
  const lines = purchase.lines.map(line => {
    const materialId = requiredId(line?.mid, "invalid_legacy_purchase_material_id");
    const rollId = requiredId(line?.rid, "invalid_legacy_purchase_roll_id");
    const key = materialId + "|" + rollId;
    if (seen.has(key)) fail("duplicate_legacy_purchase_roll");
    seen.add(key);
    const quantity = strictNumber(line?.q, "invalid_legacy_purchase_quantity");
    const unitCost = strictNumber(line?.buy, "invalid_legacy_purchase_unit_cost", { allowZero: true });
    const warehouse = String(line?.warehouse ?? "");
    if (!["1", "2", "3"].includes(warehouse)) fail("invalid_legacy_purchase_warehouse");
    return Object.freeze({ materialId, rollId, quantity, unitCost, warehouse });
  });
  const invoiceMetadata = Object.freeze({
    invoiceNumber: String(purchase?.no ?? "").trim().slice(0, 120),
    supplier: String(purchase?.supplier ?? "").trim().slice(0, 200),
    invoiceDate: String(purchase?.d ?? "").trim().slice(0, 40),
    notes: String(purchase?.notes ?? "").trim().slice(0, 1000),
    totalCost: Math.round(lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0) * 100) / 100
  });
  return Object.freeze({ purchaseId, lines: Object.freeze(lines), invoiceMetadata });
}
