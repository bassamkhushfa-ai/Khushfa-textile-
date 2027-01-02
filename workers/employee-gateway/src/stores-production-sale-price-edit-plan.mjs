/**
 * Pure price-edit planner for the deployed stores invoice layout.
 *
 * Headers live at sales/{saleId}; lines and priceEdits are nested subcollections.
 * The header remains immutable during a price edit; totals are derived from lines.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const round = (value, places = 2) => {
  const scale = 10 ** places;
  return Math.round((Number(value) + Number.EPSILON) * scale) / scale;
};
const safeId = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const amount = (value, code, { positive = false } = {}) => {
  if (value == null || (typeof value === "string" && !value.trim())) fail(code);
  const number = Number(value);
  if (!Number.isFinite(number) || (positive && number <= 0)) fail(code);
  return number;
};
function orderedLines(lines) {
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 20) fail("invalid_store_sale_lines");
  const seen = new Set();
  return lines.map(line => {
    const id = safeId(line?.id, "invalid_store_sale_line_id");
    if (seen.has(id)) fail("duplicate_store_sale_line_id");
    seen.add(id);
    const name = String(line?.name ?? "").trim();
    if (!name || name.length > 160) fail("invalid_store_sale_line_name");
    const quantity = amount(line.q, "invalid_store_sale_line_quantity", { positive: true });
    const price = amount(line.p, "invalid_store_sale_line_price");
    if (price < 0) fail("invalid_store_sale_line_price");
    return { id, name, quantity, price, lineTotal: round(quantity * price) };
  }).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}
export function planProductionSalePriceEdit({
  saleHeader, lines, lineIndex, newPrice, priceEditId, at
} = {}) {
  const saleId = safeId(saleHeader?.id, "invalid_store_sale_id");
  const editId = safeId(priceEditId, "invalid_store_price_edit_id");
  if (saleHeader.void === true) fail("price_edit_requires_posted_invoice");
  const ordered = orderedLines(lines);
  if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= ordered.length) {
    fail("invalid_store_sale_line_index");
  }
  if (at == null || !["string", "number", "boolean", "object"].includes(typeof at)) {
    fail("invalid_store_price_edit_timestamp");
  }
  const target = ordered[lineIndex];
  const nextPrice = amount(newPrice, "invalid_store_sale_new_price", { positive: true });
  if (nextPrice > 1000000000) fail("invalid_store_sale_new_price");
  const oldPrice = target.price;
  if (round(nextPrice, 4) === round(oldPrice, 4)) fail("store_sale_price_unchanged");
  const previousTotal = round(ordered.reduce((sum, line) => sum + line.lineTotal, 0));
  const nextLineTotal = round(target.quantity * nextPrice);
  const deltaTotal = round(nextLineTotal - target.lineTotal);
  const total = round(previousTotal + deltaTotal);
  const discount = amount(saleHeader.disc ?? 0, "invalid_store_sale_discount");
  if (discount < 0 || discount > total || total <= 0) fail("price_edit_invalid_invoice_total");
  return Object.freeze({
    saleId, priceEditId: editId, lineId: target.id, lineIndex,
    item: target.name, quantity: target.quantity,
    oldPrice: round(oldPrice, 4), newPrice: round(nextPrice, 4),
    previousTotal, total, deltaTotal, netTotal: round(total - discount),
    lineUpdate: Object.freeze({ p: round(nextPrice, 4) }),
    // Exact append-only audit fields accepted by the published production rules.
    priceEditDocument: Object.freeze({
      lineIndex, item: target.name,
      oldPrice: round(oldPrice, 4), newPrice: round(nextPrice, 4), at
    })
  });
}
