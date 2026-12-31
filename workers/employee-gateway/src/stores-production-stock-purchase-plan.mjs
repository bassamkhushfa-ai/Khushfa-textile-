/**
 * Pure planner for purchases using the published stores inventory schema.
 * New rolls start with open=0 and receive one inbound movement, preventing
 * the opening balance from being counted twice. Existing roll.open is kept
 * unchanged; purchases are represented only by movements.
 */
import { planOpeningRollCost, planWeightedAveragePurchase } from "./roll-cost-ledger.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;

export function planProductionStockPurchase({ purchaseId, supplier = "", date, lines } = {}) {
  const id = safeId(purchaseId, "invalid_purchase_id", 60);
  const day = String(date?.day ?? "").trim();
  const timestamp = Number(date?.timestamp);
  if (!day || day.length > 20 || !Number.isFinite(timestamp) || timestamp <= 0) fail("invalid_purchase_date");
  if (!Array.isArray(lines) || !lines.length || lines.length > 4) fail("invalid_purchase_lines");
  const seen = new Set();
  const movements = [];
  const newRolls = [];
  const costByMaterial = Object.create(null);
  const purchaseLines = [];
  let totalQuantity = 0;

  lines.forEach((line, index) => {
    const materialId = safeId(line?.materialId, "invalid_purchase_material_id");
    const rollId = safeId(line?.rollId, "invalid_purchase_roll_id");
    const key = materialId + "|" + rollId;
    if (seen.has(key)) fail("duplicate_purchase_roll_line");
    seen.add(key);
    const quantity = Number(line?.quantity);
    const unitCost = Number(line?.unitCost);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) fail("invalid_purchase_quantity");
    if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 100000000) fail("invalid_purchase_unit_cost");
    const warehouse = String(line?.warehouse ?? "");
    if (!["1", "2", "3"].includes(warehouse)) fail("invalid_purchase_warehouse");
    const exists = line?.rollExists === true;
    const currentAvailable = Number(line?.currentAvailable ?? 0);
    if (!Number.isFinite(currentAvailable) || currentAvailable < 0) fail("invalid_current_roll_balance");
    if (exists && currentAvailable <= 0) fail("depleted_roll_cannot_be_replenished");
    if (!exists && currentAvailable !== 0) fail("new_roll_must_start_at_zero");
    if (exists && String(line?.currentWarehouse ?? "") !== warehouse) fail("purchase_warehouse_mismatch");

    let nextCost;
    if (exists) {
      const currentCost = line?.currentCost;
      if (!currentCost || Number(currentCost.quantity) !== round2(currentAvailable)) {
        fail("purchase_cost_balance_mismatch");
      }
      if (Number(currentCost.quantity) === 0 && Number(currentCost.remainingCostValue) === 0 &&
          Number.isSafeInteger(currentCost.revision) && currentCost.revision >= 1) {
        const openingCost = planOpeningRollCost({ quantity, unitCost });
        nextCost = Object.freeze({ ...openingCost, revision: currentCost.revision + 1 });
      } else {
        nextCost = planWeightedAveragePurchase(currentCost, { quantity, unitCost });
      }
    } else {
      nextCost = planOpeningRollCost({ quantity, unitCost });
      newRolls.push(Object.freeze({
        materialId,
        roll: Object.freeze({ id: rollId, name: String(line?.rollName ?? "").trim() || "رول", open: 0, warehouse })
      }));
    }

    const movementId = safeId("purchase_" + id + "_" + index, "invalid_purchase_movement_id");
    movements.push(Object.freeze({
      id: movementId, mid: materialId, rid: rollId, t: "in",
      q: round2(quantity), ts: timestamp, d: day
    }));
    if (!costByMaterial[materialId]) costByMaterial[materialId] = Object.create(null);
    costByMaterial[materialId][rollId] = Object.freeze({
      quantity: nextCost.quantity,
      remainingCostValue: nextCost.remainingCostValue,
      averageUnitCost: nextCost.averageUnitCost,
      revision: nextCost.revision
    });
    purchaseLines.push(Object.freeze({
      mid: materialId, rid: rollId,
      name: String(line?.name ?? line?.rollName ?? "").trim(),
      q: String(round2(quantity)), buy: String(unitCost),
      warehouse, movementId
    }));
    totalQuantity = round2(totalQuantity + quantity);
  });

  const costs = Object.freeze(Object.fromEntries(
    Object.entries(costByMaterial).map(([materialId, rolls]) => [materialId, Object.freeze(rolls)])
  ));
  return Object.freeze({
    purchase: Object.freeze({
      id, no: String("PUR-" + id), supplier: String(supplier).trim(),
      d: day, notes: "", ts: timestamp, lines: Object.freeze(purchaseLines)
    }),
    newRolls: Object.freeze(newRolls),
    movements: Object.freeze(movements),
    costs,
    totalQuantity
  });
}
