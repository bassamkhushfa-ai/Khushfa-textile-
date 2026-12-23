/**
 * Pure, read-only adapter from a saved legacy KAPP sale to the Worker request.
 * It never reads browser storage, calls the network, or mutates legacy records.
 */
export function buildLegacySaleWorkerPayload({ sale, materials, workspaceId, workspaceExchangeRate }) {
  const fail = code => { throw Object.assign(new Error(code), { code }); };
  const id = (value, code) => {
    const text = String(value == null ? "" : value);
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(text)) fail(code);
    return text;
  };
  const number = (value, code, allowZero = false) => {
    const normalized = String(value == null ? "" : value).trim()
      .replace(/[٠-٩۰-۹]/g, d => {
        const n = d.charCodeAt(0);
        return String(n >= 0x06f0 ? n - 0x06f0 : n - 0x0660);
      }).replace(/٫/g, ".").replace(/,/g, ".");
    const n = Number(normalized);
    if (!Number.isFinite(n) || (allowZero ? n < 0 : n <= 0)) fail(code);
    return n;
  };
  const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const text = (value, max, code) => {
    const result = String(value == null ? "" : value).trim();
    if (result.length > max) fail(code);
    return result;
  };

  if (!sale || typeof sale !== "object" || sale.void) fail("legacy_sale_unavailable");
  if (sale.type || !Array.isArray(sale.lines) || !sale.lines.length) fail("legacy_sale_shape_unsupported");
  const workspace = id(workspaceId, "invalid_workspace");
  const saleId = id(sale.id, "invalid_idempotency_key");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(saleId)) fail("invalid_idempotency_key");
  const saleNo = text(sale.no, 80, "invalid_sale_number");
  if (!saleNo) fail("invalid_sale_number");
  if (sale.kind !== "ws" && sale.kind !== "rt") fail("invalid_sale_kind");

  const rate = number(workspaceExchangeRate, "workspace_exchange_rate_missing");
  const invoiceRate = number(sale.accountFxRate, "invoice_exchange_rate_missing");
  if (Math.abs(rate - invoiceRate) > 0.000001) fail("invoice_exchange_rate_mismatch");

  const materialById = new Map((Array.isArray(materials) ? materials : [])
    .filter(item => item && typeof item === "object")
    .map(item => [String(item.id), item]));
  const lines = [];
  const deductions = new Map();

  for (const line of sale.lines) {
    if (!line || typeof line !== "object" || line.awaitingAllocation) continue;
    if (line.external) fail("external_sale_line_unsupported");
    const itemId = id(line.mid, "legacy_material_missing");
    const rollId = id(line.rid, "legacy_roll_missing");
    const material = materialById.get(itemId);
    if (!material || material.external) fail("legacy_material_missing");
    const roll = (Array.isArray(material.rolls) ? material.rolls : [])
      .find(entry => entry && String(entry.id) === rollId);
    if (!roll) fail("legacy_roll_missing");
    if (roll.external) fail("external_sale_line_unsupported");
    const warehouse = id(roll.warehouse || material.warehouse || "1", "invalid_warehouse");
    const partitionId = "warehouse_" + warehouse;
    const quantity = number(line.q, "invalid_quantity");
    const price = number(line.p, "invalid_price", true);
    if (price <= 0) fail("invalid_price");
    lines.push({
      itemId, rollId, partitionId, quantity, price,
      itemName: text(line.name || material.name, 200, "invalid_item_name"),
      itemNumber: text(line.num || material.num, 80, "invalid_item_number"),
      rollName: text(line.roll || roll.name, 120, "invalid_roll_name")
    });
    const key = partitionId + "/" + rollId;
    deductions.set(key, (deductions.get(key) || 0) + quantity);
  }

  if (!lines.length) fail("legacy_sale_has_no_stock_lines");
  if (lines.length > 4) fail("worker_line_limit_exceeded");
  const partitionIds = [...new Set(lines.map(line => line.partitionId))];
  if (partitionIds.length > 2) fail("worker_partition_limit_exceeded");
  const deductionList = [...deductions.entries()].map(([key, quantity]) => {
    const split = key.indexOf("/");
    return { partitionId: key.slice(0, split), rollId: key.slice(split + 1), quantity: round2(quantity) };
  });
  if (deductionList.length > 4) fail("worker_deduction_limit_exceeded");

  const gross = round2(lines.reduce((sum, line) => sum + line.quantity * line.price, 0));
  const discount = number(sale.disc == null || sale.disc === "" ? 0 : sale.disc, "invalid_discount", true);
  if (discount > gross) fail("invalid_discount");
  const total = round2(gross - discount);
  const paid = number(sale.paid == null || sale.paid === "" ? 0 : sale.paid, "invalid_paid", true);

  return {
    workspaceId: workspace,
    idempotencyKey: saleId,
    saleNo,
    date: text(sale.d, 32, "invalid_sale_date"),
    customer: text(sale.cust, 200, "invalid_customer"),
    phone: text(sale.phone, 40, "invalid_phone"),
    kind: sale.kind,
    note: text(sale.note, 1000, "invalid_note"),
    gross,
    discount,
    total,
    paid,
    lines,
    deductions: deductionList
  };
}
