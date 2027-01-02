/**
 * Manager-only manual stock movements against the deployed inventory schema.
 *
 * The deployed roll document has no mutable balance/revision fields. Quantity
 * is reconstructed from roll.open + immutable movements; the manager-private
 * per-material cost document serializes all migrated writers and carries the
 * weighted-average cost state. A stale movement query fails closed.
 */
import { planRollMovement, assertRollSalePlanCurrent } from "./roll-stock-ledger.mjs";
import { planManualRollCostMovement } from "./roll-cost-ledger.mjs";
import { planNestedRollGuardTransitions } from "./stores-production-nested-roll-guard-batch.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();

function readMovementBalance(opening, snapshots, materialId, rollId) {
  let balance = Number(opening);
  if (!Number.isFinite(balance) || balance < 0) fail("movement_roll_opening_invalid");
  for (const snapshot of snapshots) {
    if (!snapshot.exists()) continue;
    const movement = snapshot.data() || {};
    if (movement.mid !== materialId || movement.rid !== rollId) continue;
    if (movement.id !== snapshot.id || !["in", "out", "adj"].includes(movement.t)) {
      fail("movement_history_schema_invalid");
    }
    const quantity = Number(movement.q);
    if (!Number.isFinite(quantity) || quantity === 0 ||
        (movement.t !== "adj" && quantity < 0)) fail("movement_history_quantity_invalid");
    balance += movement.t === "out" ? -quantity : quantity;
  }
  balance = round2(balance);
  if (balance < 0) fail("movement_history_oversold");
  return balance;
}

export function createDeployedSchemaStockMovements(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  for (const name of ["doc", "collection", "where", "query", "getDocs", "runTransaction", "serverTimestamp"]) {
    if (typeof api?.[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];
  const materialRef = id => api.doc(db, ...root, "inventory", id);
  const rollRef = (mid, rid) => api.doc(db, ...root, "inventory", mid, "rolls", rid);
  const costRef = mid => api.doc(db, ...root, "privateFinanceInventory", mid);
  const movementRef = id => api.doc(db, ...root, "movements", id);
  const movementCollection = api.collection(db, ...root, "movements");

  async function postMovement(args = {}) {
    const materialId = safeId(args.materialId, "invalid_material_id");
    const rollId = safeId(args.rollId, "invalid_roll_id");
    const movementId = safeId(args.movementId, "invalid_movement_id", 60);
    const type = String(args.type ?? "");
    if (!["in", "out", "adj"].includes(type)) fail("invalid_manual_movement_type");
    const quantity = Number(args.quantity);
    if (!Number.isFinite(quantity) || Math.abs(quantity) > 1000000 ||
        (type === "adj" ? quantity === 0 : quantity <= 0)) {
      fail("invalid_manual_movement_quantity");
    }
    const timestamp = Number(args.date?.timestamp);
    const day = String(args.date?.day ?? "").trim();
    if (!Number.isFinite(timestamp) || timestamp <= 0 || !day || day.length > 20) {
      fail("invalid_manual_movement_date");
    }

    // Query before the transaction, then re-read every returned movement by
    // reference inside it. The private cost document is the shared write lock.
    const historyQuery = api.query(movementCollection, api.where("mid", "==", materialId));
    const historyResult = await api.getDocs(historyQuery);
    const relevant = (historyResult.docs || []).filter(snapshot => {
      const movement = snapshot.data() || {};
      return movement.mid === materialId && movement.rid === rollId;
    });
    if (relevant.length > 400) fail("movement_history_too_large_for_atomic_transaction");

    const refs = {
      material: materialRef(materialId),
      roll: rollRef(materialId, rollId),
      cost: costRef(materialId),
      movement: movementRef(movementId),
      history: relevant.map(snapshot => movementRef(snapshot.id))
    };

    return api.runTransaction(db, async transaction => {
      const snapshots = await Promise.all([
        transaction.get(refs.material),
        transaction.get(refs.roll),
        transaction.get(refs.cost),
        transaction.get(refs.movement),
        ...refs.history.map(ref => transaction.get(ref))
      ]);
      const [materialSnap, rollSnap, costSnap, movementSnap] = snapshots;
      if (!materialSnap.exists()) fail("movement_material_not_found");
      if (!rollSnap.exists()) fail("movement_roll_not_found");
      if (!costSnap.exists()) fail("movement_roll_cost_missing");
      if (movementSnap.exists()) fail("stock_movement_already_exists");

      const material = materialSnap.data() || {};
      const roll = rollSnap.data() || {};
      const costDocument = costSnap.data() || {};
      if (material.id !== materialId || roll.id !== rollId ||
          typeof roll.name !== "string" || !roll.name.trim()) {
        fail("movement_inventory_identity_mismatch");
      }
      if (!Number.isFinite(Number(roll.open)) || Number(roll.open) < 0) {
        fail("movement_roll_opening_invalid");
      }
      const warehouse = roll.warehouse == null ? null : String(roll.warehouse);
      if (warehouse !== null && !["1", "2", "3"].includes(warehouse)) {
        fail("movement_roll_warehouse_invalid");
      }
      if (costDocument.materialId !== materialId ||
          !costDocument.rolls || typeof costDocument.rolls !== "object") {
        fail("movement_cost_document_schema_invalid");
      }
      const cost = costDocument.rolls[rollId];
      if (!cost || !Number.isSafeInteger(cost.revision) || cost.revision < 1 ||
          !Number.isFinite(Number(cost.quantity)) ||
          !Number.isFinite(Number(cost.remainingCostValue)) ||
          !Number.isFinite(Number(cost.averageUnitCost))) {
        fail("movement_roll_cost_missing_or_invalid");
      }

      const historySnapshots = snapshots.slice(4);
      const available = readMovementBalance(roll.open, historySnapshots, materialId, rollId);
      if (round2(Number(cost.quantity)) !== available) fail("movement_cost_stock_balance_mismatch");

      const balanceKey = materialId + "|" + rollId;
      const balances = { [balanceKey]: { available, revision: cost.revision } };
      const update = planRollMovement(balances, { materialId, rollId, type, quantity })[0];
      assertRollSalePlanCurrent(balances, [update]);
      const nextCost = planManualRollCostMovement(cost, {
        type, quantity, unitCost: args.unitCost
      });
      if (round2(nextCost.quantity) !== update.nextAvailable) {
        fail("movement_cost_stock_balance_mismatch");
      }

      const nextCostDocument = {
        ...costDocument,
        materialId,
        rolls: {
          ...costDocument.rolls,
          [rollId]: {
            quantity: nextCost.quantity,
            remainingCostValue: nextCost.remainingCostValue,
            averageUnitCost: nextCost.averageUnitCost,
            revision: nextCost.revision
          }
        },
        updatedAt: api.serverTimestamp(),
        updatedBy: session.uid
      };
      const movement = {
        id: movementId,
        mid: materialId,
        rid: rollId,
        t: type,
        q: type === "adj" ? quantity : round2(quantity),
        ts: timestamp,
        d: day
      };
      const guardPlan = planNestedRollGuardTransitions({
        rolls: [{
          materialId, rollId, roll,
          ledgerAvailable: available,
          history: historySnapshots.map(snapshot => snapshot.data()).filter(Boolean)
        }],
        movements: [movement]
      });
      const guard = guardPlan.updates[0];
      if (!guard) fail("movement_roll_guard_plan_missing");

      transaction.set(refs.cost, nextCostDocument);
      transaction.set(refs.movement, movement);
      transaction.update(refs.roll, {
        available: guard.available,
        revision: guard.revision,
        lastMovementId: guard.lastMovementId
      });
      return Object.freeze({
        movementId,
        materialId,
        rollId,
        previousAvailable: update.previousAvailable,
        available: update.nextAvailable,
        costRevision: nextCost.revision,
        guardRevision: guard.revision
      });
    });
  }

  return Object.freeze({ postMovement });
}
