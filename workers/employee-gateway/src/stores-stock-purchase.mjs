/**
 * Stores-native purchase receipt transaction.
 * A purchase can introduce new rolls or add meters to an existing roll.
 * The purchase header, balance revisions, and immutable inbound movements
 * are committed atomically. Purchase cost remains in the manager-only header.
 */
import { planRollPurchase, planRollMovement, assertRollSalePlanCurrent } from "./roll-stock-ledger.mjs";
import { planOpeningRollCost, planWeightedAveragePurchase } from "./roll-cost-ledger.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safe = (value, code, max = 80) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id.includes("|")) fail(code);
  return id;
};

export function createStoresStockPurchaseService(api, db, session) {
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

  async function postPurchase(args = {}) {
    const purchaseId = safe(args.purchaseId, "invalid_purchase_id", 60);
    // Four lines keep the combined rule document-access budget conservative.
    if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 4) {
      fail("invalid_store_purchase_lines");
    }
    if (args.lines.some(line => !Number.isFinite(Number(line?.quantity)) ||
        Number(line.quantity) > 1000000)) fail("invalid_roll_purchase_line");
    const normalizedLines = args.lines.map(line => ({
      ...line,
      materialId: safe(line?.materialId, "invalid_purchase_material_id"),
      rollId: safe(line?.rollId, "invalid_purchase_roll_id"),
      warehouse: String(line?.warehouse ?? "")
    }));
    const plan = planRollPurchase({ purchaseId, lines: normalizedLines });
    const purchaseRef = api.doc(db, ...base, "stockPurchases", purchaseId);
    const entries = plan.lines.map(line => {
      const movementId = "purchase_" + purchaseId + "_" + line.index;
      if (movementId.length > 120) fail("invalid_purchase_id");
      const balanceId = line.materialId + "|" + line.rollId;
      return {
        line, movementId, balanceId,
        material: api.doc(db, ...base, "materials", line.materialId),
        balance: api.doc(db, ...base, "rollBalances", balanceId),
        movement: api.doc(db, ...base, "stockMovements", movementId),
        cost: api.doc(db, ...base, "privateFinanceInventory", balanceId)
      };
    });
    const materials = [...new Map(entries.map(entry => [entry.line.materialId, entry.material])).values()];

    return api.runTransaction(db, async transaction => {
      const [purchaseSnap, materialSnaps, balanceSnaps, movementSnaps, costSnaps] = await Promise.all([
        transaction.get(purchaseRef),
        Promise.all(materials.map(ref => transaction.get(ref))),
        Promise.all(entries.map(entry => transaction.get(entry.balance))),
        Promise.all(entries.map(entry => transaction.get(entry.movement))),
        Promise.all(entries.map(entry => transaction.get(entry.cost)))
      ]);
      if (purchaseSnap.exists()) fail("stock_purchase_already_exists");
      if (materialSnaps.some(snap => !snap.exists() || snap.data().active !== true)) {
        fail("purchase_material_not_found_or_inactive");
      }
      if (movementSnaps.some(snap => snap.exists())) fail("purchase_movement_already_exists");

      const balanceUpdates = [];
      const balanceDocuments = Object.create(null);
      let createdRollCount = 0;
      let replenishedRollCount = 0;
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        const snap = balanceSnaps[index];
        const { line } = entry;
        const costSnap = costSnaps[index];
        if (snap.exists()) {
          const current = snap.data();
          if (current.materialId !== line.materialId || current.rollId !== line.rollId) {
            fail("purchase_roll_balance_identity_mismatch");
          }
          if (!Number.isFinite(Number(current.available)) || Number(current.available) <= 0) {
            fail("purchase_depleted_roll_cannot_be_reused");
          }
          if (String(current.warehouse ?? "") !== line.warehouse) {
            fail("purchase_existing_roll_warehouse_mismatch");
          }
          if (!costSnap.exists()) fail("purchase_roll_cost_missing");
          const currentCost = costSnap.data();
          if (currentCost.materialId !== line.materialId || currentCost.rollId !== line.rollId ||
              Number(currentCost.quantity) !== Number(current.available)) fail("purchase_roll_cost_balance_mismatch");
          const nextCost = planWeightedAveragePurchase(currentCost, { quantity: line.quantity, unitCost: line.unitCost });
          balanceDocuments[line.key] = { available: Number(current.available), revision: current.revision };
          const update = planRollMovement(balanceDocuments, {
            materialId: line.materialId, rollId: line.rollId, type: "in", quantity: line.quantity
          })[0];
          assertRollSalePlanCurrent(balanceDocuments, [update]);
          balanceUpdates.push({ ...entry, update, nextCost, isNew: false });
          replenishedRollCount += 1;
        } else {
          if (costSnap.exists()) fail("purchase_orphan_roll_cost");
          const nextCost = planOpeningRollCost({ quantity: line.quantity, unitCost: line.unitCost });
          const update = Object.freeze({
            previousAvailable: 0, nextAvailable: line.quantity, nextRevision: 1
          });
          balanceUpdates.push({ ...entry, update, nextCost, isNew: true });
          createdRollCount += 1;
        }
      }

      const movementIds = [];
      const linesByMovementId = {};
      for (const item of balanceUpdates) {
        const { line, movementId, balanceId, update, isNew } = item;
        const revision = isNew ? 1 : update.nextRevision;
        const previousAvailable = isNew ? 0 : update.previousAvailable;
        const nextAvailable = isNew ? line.quantity : update.nextAvailable;
        const movement = {
          movementId, operationId: purchaseId, balanceDocumentId: balanceId,
          materialId: line.materialId, rollId: line.rollId,
          type: "in", quantity: line.quantity,
          previousAvailable, nextAvailable, revision,
          reason: "purchase-in", actorUid: session.uid,
          createdAt: api.serverTimestamp()
        };
        if (isNew) {
          transaction.set(item.balance, {
            materialId: line.materialId, rollId: line.rollId,
            available: nextAvailable, revision, warehouse: line.warehouse,
            updatedAt: api.serverTimestamp(), updatedBy: session.uid,
            lastMovementId: movementId
          });
        } else {
          transaction.update(item.balance, {
            available: nextAvailable, revision,
            updatedAt: api.serverTimestamp(), updatedBy: session.uid,
            lastMovementId: movementId
          });
        }
        if (isNew) transaction.set(item.cost, {
          materialId: line.materialId, rollId: line.rollId,
          quantity: item.nextCost.quantity, remainingCostValue: item.nextCost.remainingCostValue,
          averageUnitCost: item.nextCost.averageUnitCost, revision: item.nextCost.revision,
          updatedAt: api.serverTimestamp(), updatedBy: session.uid
        });
        else transaction.update(item.cost, {
          quantity: item.nextCost.quantity, remainingCostValue: item.nextCost.remainingCostValue,
          averageUnitCost: item.nextCost.averageUnitCost, revision: item.nextCost.revision,
          updatedAt: api.serverTimestamp(), updatedBy: session.uid
        });
        transaction.set(item.movement, movement);
        movementIds.push(movementId);
        linesByMovementId[movementId] = {
          materialId: line.materialId, rollId: line.rollId,
          quantity: line.quantity, unitCost: line.unitCost,
          warehouse: line.warehouse, balanceDocumentId: balanceId,
          previousAvailable, nextAvailable, revision
        };
      }
      transaction.set(purchaseRef, {
        purchaseId, actorUid: session.uid, movementIds, linesByMovementId,
        status: "posted", createdAt: api.serverTimestamp()
      });
      return Object.freeze({
        purchaseId, movementIds: Object.freeze(movementIds),
        rollCount: entries.length, createdRollCount, replenishedRollCount
      });
    });
  }

  return Object.freeze({ postPurchase });
}

if (typeof window !== "undefined") {
  window.KhushfaStoresStockPurchase = Object.freeze({ create: createStoresStockPurchaseService });
}
