/**
 * Pure current-stock calculator for the published stores schema.
 * Reconciles opening quantity on inventory roll docs, movement docs, and
 * nested sales lines. It performs no Firestore writes and adds no fields.
 * Semantics match legacy rollStockMap: out subtracts q; in and adj add q.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
function positiveId(value, code) {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/")) fail(code);
  return id;
}
function numericQuantity(value, code) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") fail(code);
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > 1000000000) fail(code);
  return number;
}
export function calculateProductionRollAvailable({
  materialId, rollId, openingQuantity, movements = [], sales = [], excludeSaleId = ""
} = {}) {
  const mid = positiveId(materialId, "invalid_material_id");
  const rid = positiveId(rollId, "invalid_roll_id");
  let available = numericQuantity(openingQuantity, "invalid_opening_quantity");
  if (available < 0) fail("negative_opening_quantity");
  if (!Array.isArray(movements) || !Array.isArray(sales)) fail("invalid_stock_history");
  for (const movement of movements) {
    if (!movement || movement.mid !== mid || movement.rid !== rid) continue;
    if (!["in", "out", "adj"].includes(movement.t)) fail("invalid_stock_movement_type");
    const q = numericQuantity(movement.q, "invalid_stock_movement_quantity");
    available += movement.t === "out" ? -q : q;
  }
  for (const sale of sales) {
    if (!sale || sale.void === true || sale.status === "void" ||
        (excludeSaleId && String(sale.saleId ?? sale.id ?? "") === excludeSaleId)) continue;
    if (!Array.isArray(sale.lines)) fail("invalid_sale_lines");
    for (const line of sale.lines) {
      if (!line || line.external === true || line.mid !== mid || line.rid !== rid) continue;
      const q = numericQuantity(line.q, "invalid_sale_line_quantity");
      if (q <= 0) fail("invalid_sale_line_quantity");
      available -= q;
    }
  }
  available = round2(available);
  if (available < 0) fail("stock_history_overdrawn");
  return Object.freeze({ materialId: mid, rollId: rid, available });
}
