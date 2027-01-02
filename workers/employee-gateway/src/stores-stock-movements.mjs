/**
 * Stores-native manual in/out movements for already-counted rolls.
 * Each operation advances one revision and appends an immutable movement atomically.
 * New rolls must enter through the separate opening-stocktake command.
 */
import { planRollMovement, assertRollSalePlanCurrent } from "./roll-stock-ledger.mjs";
import { planManualRollCostMovement } from "./roll-cost-ledger.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safe = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id.includes("|")) fail(code);
  return id;
};

export function createStoresStockMovementService(api, db, session) {
  if (!api || !db || !session || session.role !== "manager" ||
      session.emailVerified !== true || typeof session.email !== "string" ||
      !session.email.trim() || typeof session.uid !== "string" || !session.uid ||
      typeof session.storeId !== "string" || !session.storeId) {
    fail("verified_active_store_manager_required");
  }
  for (const name of ["doc", "runTransaction", "serverTimestamp"]) {
    if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const storeId = safe(session.storeId, "invalid_store_id");
  const base = ["stores", storeId];
  async function postMovement(args = {}) {
    const materialId = safe(args.materialId, "invalid_material_id");
    const rollId = safe(args.rollId, "invalid_roll_id");
    const movementId = safe(args.movementId, "invalid_movement_id");
    const type = String(args.type || "");
    if (!["in", "out", "adj"].includes(type)) fail("invalid_manual_movement_type");
    const quantity = Number(args.quantity);
    if (!Number.isFinite(quantity) || Math.abs(quantity) > 1000000 ||
        (type === "adj" ? quantity === 0 : quantity <= 0)) fail("invalid_manual_movement_quantity");
    const reason = type === "in" ? "manual-stock-in" :
      type === "out" ? "manual-stock-out" : "manual-stock-adjustment";
    const balanceId = materialId + "|" + rollId;
    const balanceRef = api.doc(db, ...base, "rollBalances", balanceId);
    const materialRef = api.doc(db, ...base, "materials", materialId);
    const movementRef = api.doc(db, ...base, "stockMovements", movementId);
    const costRef = api.doc(db, ...base, "privateFinanceInventory", balanceId);
    return api.runTransaction(db, async transaction => {
      const [materialSnap, balanceSnap, movementSnap, costSnap] = await Promise.all([
        transaction.get(materialRef), transaction.get(balanceRef), transaction.get(movementRef), transaction.get(costRef)
      ]);
      if (!materialSnap.exists() || materialSnap.data().active !== true) fail("material_not_found_or_inactive");
      if (!balanceSnap.exists()) fail("roll_balance_not_found_use_opening_stocktake");
      if (movementSnap.exists()) fail("stock_movement_already_exists");
      if (!costSnap.exists()) fail("roll_cost_missing");
      const current = balanceSnap.data();
      if (current.materialId !== materialId || current.rollId !== rollId) fail("roll_balance_identity_mismatch");
      const cost = costSnap.data();
      if (cost.materialId !== materialId || cost.rollId !== rollId || Number(cost.quantity) !== Number(current.available)) {
        fail("roll_cost_balance_mismatch");
      }
      // Validate the canonical stock quantity first so oversell reports the
      // stock-domain error, even if a private cost record is inconsistent.
      const key = materialId + "|" + rollId;
      const balances = { [key]: { available: current.available, revision: current.revision } };
      const update = planRollMovement(balances, { materialId, rollId, type, quantity })[0];
      assertRollSalePlanCurrent(balances, [update]);
      const nextCost = planManualRollCostMovement(cost, { type, quantity, unitCost: args.unitCost });
      if (nextCost.quantity !== update.nextAvailable) fail("roll_cost_balance_mismatch");
      transaction.update(balanceRef, {
        available: update.nextAvailable, revision: update.nextRevision,
        updatedAt: api.serverTimestamp(), updatedBy: session.uid,
        lastMovementId: movementId
      });
      transaction.update(costRef, {
        quantity: nextCost.quantity, remainingCostValue: nextCost.remainingCostValue,
        averageUnitCost: nextCost.averageUnitCost, revision: nextCost.revision,
        updatedAt: api.serverTimestamp(), updatedBy: session.uid
      });
      transaction.set(movementRef, {
        movementId, operationId: movementId, balanceDocumentId: balanceId,
        materialId, rollId, type, quantity,
        previousAvailable: update.previousAvailable, nextAvailable: update.nextAvailable,
        revision: update.nextRevision, reason, actorUid: session.uid,
        createdAt: api.serverTimestamp()
      });
      return Object.freeze({ movementId, available: update.nextAvailable, revision: update.nextRevision });
    });
  }
  return Object.freeze({ postMovement });
}

if (typeof window !== "undefined") {
  window.KhushfaStoresStockMovements = Object.freeze({ create: createStoresStockMovementService });
}
