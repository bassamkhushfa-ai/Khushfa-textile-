/**
 * Pure legacy roll-balance reconstruction and sale allocation planner.
 * This is a tested calculation core only; it does not perform Firestore I/O.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const keyOf = (materialId, rollId) => `${String(materialId)}|${String(rollId || "")}`;

export function parseStockQuantity(value) {
  const normalized = String(value ?? "").trim()
    .replace(/[٠-٩۰-۹]/g, digit => {
      const code = digit.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    })
    .replace(/٫/g, ".").replace(/,/g, ".");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}

/**
 * Mirrors js/inventory-core.js: opening quantity + movements (out is negative;
 * in/adj use their signed quantity) - all non-void sale line quantities.
 */
export function reconstructLegacyRollBalances({ materials = [], movements = [], sales = [] } = {}) {
  const balances = Object.create(null);
  for (const material of materials) {
    if (!material || material.external) continue;
    for (const roll of Array.isArray(material.rolls) ? material.rolls : []) {
      if (!roll || roll.id == null) continue;
      const key = keyOf(material.id, roll.id);
      if (Object.hasOwn(balances, key)) fail("duplicate_roll_identity");
      balances[key] = parseStockQuantity(roll.open);
    }
  }
  for (const movement of movements) {
    if (!movement) continue;
    const key = keyOf(movement.mid, movement.rid);
    if (!Object.hasOwn(balances, key)) continue;
    const quantity = parseStockQuantity(movement.q);
    balances[key] += movement.t === "out" ? -quantity : quantity;
  }
  for (const sale of sales) {
    if (!sale || sale.void) continue;
    for (const line of Array.isArray(sale.lines) ? sale.lines : []) {
      if (!line || line.external) continue;
      const key = keyOf(line.mid, line.rid);
      if (Object.hasOwn(balances, key)) balances[key] -= parseStockQuantity(line.q);
    }
  }
  for (const key of Object.keys(balances)) {
    balances[key] = Math.round((balances[key] + Number.EPSILON) * 100) / 100;
  }
  return Object.freeze({ ...balances });
}

/**
 * Creates deterministic per-roll updates for a transaction to commit.
 * The caller MUST read every referenced balance/revision document again
 * inside one Firestore transaction and require revision === expectedRevision.
 */
export function planRollSale(balanceDocuments, lines) {
  if (!balanceDocuments || typeof balanceDocuments !== "object" || !Array.isArray(lines) || !lines.length) {
    fail("invalid_roll_sale");
  }
  const totals = new Map();
  for (const line of lines) {
    const materialId = String(line?.materialId || "");
    const rollId = String(line?.rollId || "");
    const quantity = Number(line?.quantity);
    if (!materialId || !rollId || !Number.isFinite(quantity) || quantity <= 0) fail("invalid_roll_sale_line");
    const key = keyOf(materialId, rollId);
    totals.set(key, Math.round(((totals.get(key) || 0) + quantity) * 100) / 100);
  }
  const updates = [];
  for (const [key, quantity] of [...totals.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const current = balanceDocuments[key];
    if (!current || !Number.isFinite(current.available) || !Number.isSafeInteger(current.revision) || current.revision < 0) {
      fail("missing_or_invalid_roll_balance");
    }
    const available = Math.round(current.available * 100) / 100;
    if (quantity > available + 0.0001) fail("insufficient_roll_stock");
    updates.push(Object.freeze({
      key,
      quantity,
      expectedRevision: current.revision,
      nextRevision: current.revision + 1,
      previousAvailable: available,
      nextAvailable: Math.round((available - quantity) * 100) / 100
    }));
  }
  return Object.freeze(updates);
}
