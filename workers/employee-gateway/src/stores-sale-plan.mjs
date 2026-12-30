/**
 * Pure stores-native sale transaction planner.
 *
 * It creates the exact public sale/stock changes and manager-private cost
 * result for a caller to commit in one Firestore transaction. This module
 * performs no I/O and does not authorize or persist a sale.
 */
import { planRollSale } from "./roll-stock-ledger.mjs";
import { planRollCostDeduction } from "./roll-cost-ledger.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const round = (value, places = 2) => {
  const scale = 10 ** places;
  return Math.round((value + Number.EPSILON) * scale) / scale;
};
const safeId = (value, code, max = 80) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id.includes("|")) fail(code);
  return id;
};

export function planStoresSale({ saleId, kind, actorUid, createdAt, customerName = "", lines, balances, costs } = {}) {
  const id = safeId(saleId, "invalid_store_sale_id", 120);
  const actor = safeId(actorUid, "invalid_store_sale_actor");
  if (!["retail", "wholesale"].includes(kind)) fail("invalid_store_sale_kind");
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) fail("invalid_store_sale_date");
  const customer = String(customerName ?? "").trim();
  if (customer.length > 120) fail("invalid_store_sale_customer");
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 20) fail("invalid_store_sale_lines");

  const normalizedLines = lines.map((line, index) => {
    const materialId = safeId(line?.materialId, "invalid_store_sale_material");
    const rollId = safeId(line?.rollId, "invalid_store_sale_roll");
    const quantity = Number(line?.quantity);
    const salePrice = Number(line?.salePrice);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000 ||
        !Number.isFinite(salePrice) || salePrice <= 0 || salePrice > 1000000000) {
      fail("invalid_store_sale_line_amount");
    }
    return Object.freeze({
      lineId: String(index + 1), materialId, rollId,
      quantity: round(quantity), salePrice: round(salePrice, 4),
      lineTotal: round(round(quantity) * round(salePrice, 4))
    });
  });
  const stockUpdates = planRollSale(balances, normalizedLines.map(line => ({
    materialId: line.materialId, rollId: line.rollId, quantity: line.quantity
  })));
  const costUpdates = [];
  let costOfGoods = 0;
  for (const stock of stockUpdates) {
    const current = costs && costs[stock.key];
    if (!current || current.materialId !== stock.key.split("|")[0] ||
        current.rollId !== stock.key.split("|").slice(1).join("|") ||
        Number(current.quantity) !== stock.previousAvailable) {
      fail("store_sale_roll_cost_missing_or_mismatched");
    }
    const next = planRollCostDeduction(current, stock.quantity);
    if (next.quantity !== stock.nextAvailable) fail("store_sale_cost_stock_mismatch");
    costOfGoods = round(costOfGoods + next.deductedCostValue, 4);
    costUpdates.push(Object.freeze({ key: stock.key, ...next }));
  }
  const total = round(normalizedLines.reduce((sum, line) => sum + line.lineTotal, 0));
  const profit = round(total - costOfGoods, 4);
  const saleDocument = Object.freeze({
    saleId: id, kind, actorUid: actor, createdAt, customerName: customer,
    status: "posted", total, lines: Object.freeze(normalizedLines)
  });
  const privateFinanceDocument = Object.freeze({
    saleId: id, costOfGoods, grossProfit: profit, revenue: total,
    createdAt, actorUid: actor
  });
  return Object.freeze({
    saleDocument, privateFinanceDocument,
    stockUpdates: Object.freeze(stockUpdates),
    costUpdates: Object.freeze(costUpdates)
  });
}


/**
 * Deterministically allocates a requested material quantity to its smallest
 * available rolls first. This is a pure planner; the caller must re-read every
 * selected balance and its private cost inside the posting transaction.
 */
export function allocateStoresSaleLines({ materialId, quantity, salePrice, rolls } = {}) {
  const material = safeId(materialId, "invalid_store_sale_material");
  const requested = round(Number(quantity));
  const price = round(Number(salePrice), 4);
  if (!Number.isFinite(requested) || requested <= 0 ||
      !Number.isFinite(price) || price <= 0 || !Array.isArray(rolls) || !rolls.length) {
    fail("invalid_store_sale_allocation");
  }
  const eligible = rolls.map(roll => {
    const rollId = safeId(roll?.rollId, "invalid_store_sale_roll");
    const available = round(Number(roll?.available));
    const revision = Number(roll?.revision);
    if (!Number.isFinite(available) || available <= 0 ||
        !Number.isSafeInteger(revision) || revision < 1) {
      fail("invalid_store_sale_allocation_roll");
    }
    return { rollId, available, revision };
  }).sort((a, b) => a.available - b.available || a.rollId.localeCompare(b.rollId));
  if (new Set(eligible.map(roll => roll.rollId)).size !== eligible.length) {
    fail("duplicate_store_sale_allocation_roll");
  }
  const total = round(eligible.reduce((sum, roll) => sum + roll.available, 0));
  if (requested > total + 0.0001) fail("insufficient_material_stock");
  let remaining = requested;
  const lines = [];
  for (const roll of eligible) {
    if (remaining <= 0.0001) break;
    const take = round(Math.min(remaining, roll.available));
    if (take > 0) lines.push(Object.freeze({
      materialId: material, rollId: roll.rollId,
      quantity: take, salePrice: price
    }));
    remaining = round(remaining - take);
  }
  if (remaining > 0.0001) fail("insufficient_material_stock");
  return Object.freeze(lines);
}
