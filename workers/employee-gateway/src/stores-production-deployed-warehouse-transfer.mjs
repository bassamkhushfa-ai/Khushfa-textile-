/**
 * Manager-only warehouse transfer for two existing rolls of the same material.
 * Uses deployed movement documents and the manager-private weighted-average
 * cost ledger. Both legs and both cost states commit in one transaction.
 */
import { planRollTransfer, assertRollSalePlanCurrent } from "./roll-stock-ledger.mjs";
import { planRollCostTransfer } from "./roll-cost-ledger.mjs";
import { planNestedRollGuardTransitions } from "./stores-production-nested-roll-guard-batch.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const round2 = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();

function balanceFromHistory(opening, snapshots, materialId, rollId) {
  let available = Number(opening);
  if (!Number.isFinite(available) || available < 0) fail("transfer_opening_balance_invalid");
  for (const snapshot of snapshots) {
    if (!snapshot.exists()) continue;
    const movement = snapshot.data() || {};
    if (movement.mid !== materialId || movement.rid !== rollId) continue;
    if (movement.id !== snapshot.id || !["in", "out", "adj"].includes(movement.t)) {
      fail("transfer_movement_history_invalid");
    }
    const quantity = Number(movement.q);
    if (!Number.isFinite(quantity) || quantity === 0 ||
        (movement.t !== "adj" && quantity < 0)) fail("transfer_movement_quantity_invalid");
    available += movement.t === "out" ? -quantity : quantity;
  }
  available = round2(available);
  if (available < 0) fail("transfer_negative_stock_history");
  return available;
}

export function createDeployedSchemaWarehouseTransfer(api, db, session) {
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

  async function transfer(args = {}) {
    const materialId = safeId(args.materialId, "invalid_material_id");
    const fromRollId = safeId(args.fromRollId, "invalid_source_roll_id");
    const toRollId = safeId(args.toRollId, "invalid_target_roll_id");
    if (fromRollId === toRollId) fail("transfer_rolls_must_be_distinct");
    const transferId = safeId(args.transferId, "invalid_transfer_id", 48);
    const outMovementId = safeId("tr_out_" + transferId, "invalid_transfer_movement_id", 60);
    const inMovementId = safeId("tr_in_" + transferId, "invalid_transfer_movement_id", 60);
    const quantity = Number(args.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000 ||
        round2(quantity) <= 0) fail("invalid_transfer_quantity");
    const timestamp = Number(args.date?.timestamp);
    const day = String(args.date?.day ?? "").trim();
    if (!Number.isFinite(timestamp) || timestamp <= 0 || !day || day.length > 20) {
      fail("invalid_transfer_date");
    }

    // Pre-query only discovers history refs. Every result is re-read in the
    // transaction; both roll cost states share one material-level lock doc.
    const historyQuery = api.query(movementCollection, api.where("mid", "==", materialId));
    const historyResult = await api.getDocs(historyQuery);
    const relevant = (historyResult.docs || []).filter(snapshot => {
      const movement = snapshot.data() || {};
      return movement.mid === materialId &&
        (movement.rid === fromRollId || movement.rid === toRollId);
    });
    if (relevant.length > 400) fail("transfer_history_too_large_for_atomic_transaction");

    const refs = {
      material: materialRef(materialId),
      source: rollRef(materialId, fromRollId),
      target: rollRef(materialId, toRollId),
      cost: costRef(materialId),
      outMovement: movementRef(outMovementId),
      inMovement: movementRef(inMovementId),
      history: relevant.map(snapshot => movementRef(snapshot.id))
    };

    return api.runTransaction(db, async transaction => {
      const snapshots = await Promise.all([
        transaction.get(refs.material), transaction.get(refs.source),
        transaction.get(refs.target), transaction.get(refs.cost),
        transaction.get(refs.outMovement), transaction.get(refs.inMovement),
        ...refs.history.map(ref => transaction.get(ref))
      ]);
      const [materialSnap, sourceSnap, targetSnap, costSnap, outSnap, inSnap] = snapshots;
      if (!materialSnap.exists()) fail("transfer_material_not_found");
      if (!sourceSnap.exists() || !targetSnap.exists()) fail("transfer_roll_not_found");
      if (!costSnap.exists()) fail("transfer_cost_ledger_missing");
      if (outSnap.exists() || inSnap.exists()) fail("transfer_id_already_used");

      const material = materialSnap.data() || {};
      const source = sourceSnap.data() || {};
      const target = targetSnap.data() || {};
      const costDocument = costSnap.data() || {};
      if (material.id !== materialId || source.id !== fromRollId || target.id !== toRollId ||
          !source.name || !target.name) fail("transfer_inventory_identity_mismatch");
      const sourceWarehouse = String(source.warehouse ?? "");
      const targetWarehouse = String(target.warehouse ?? "");
      if (!["1", "2", "3"].includes(sourceWarehouse) ||
          !["1", "2", "3"].includes(targetWarehouse) ||
          sourceWarehouse === targetWarehouse) fail("transfer_warehouses_must_differ");
      if (costDocument.materialId !== materialId ||
          !costDocument.rolls || typeof costDocument.rolls !== "object") {
        fail("transfer_cost_document_schema_invalid");
      }
      const sourceCost = costDocument.rolls[fromRollId];
      const targetCost = costDocument.rolls[toRollId];
      for (const cost of [sourceCost, targetCost]) {
        if (!cost || !Number.isSafeInteger(cost.revision) || cost.revision < 1 ||
            !Number.isFinite(Number(cost.quantity)) ||
            !Number.isFinite(Number(cost.remainingCostValue)) ||
            !Number.isFinite(Number(cost.averageUnitCost))) {
          fail("transfer_roll_cost_missing_or_invalid");
        }
      }

      const historySnapshots = snapshots.slice(6);
      const sourceHistory = [];
      const targetHistory = [];
      for (let i = 0; i < relevant.length; i++) {
        const movement = relevant[i].data() || {};
        if (movement.rid === fromRollId) sourceHistory.push(historySnapshots[i]);
        if (movement.rid === toRollId) targetHistory.push(historySnapshots[i]);
      }
      const sourceAvailable = balanceFromHistory(source.open, sourceHistory, materialId, fromRollId);
      const targetAvailable = balanceFromHistory(target.open, targetHistory, materialId, toRollId);
      if (round2(sourceCost.quantity) !== sourceAvailable ||
          round2(targetCost.quantity) !== targetAvailable) {
        fail("transfer_cost_stock_balance_mismatch");
      }

      const balances = {
        [materialId + "|" + fromRollId]: { available: sourceAvailable, revision: sourceCost.revision },
        [materialId + "|" + toRollId]: { available: targetAvailable, revision: targetCost.revision }
      };
      const stockUpdates = planRollTransfer(balances, {
        materialId, fromRollId, toRollId, quantity
      });
      assertRollSalePlanCurrent(balances, stockUpdates);
      const costUpdates = planRollCostTransfer(sourceCost, targetCost, quantity);
      if (round2(costUpdates.source.quantity) !== stockUpdates.find(x => x.key.endsWith("|" + fromRollId)).nextAvailable ||
          round2(costUpdates.target.quantity) !== stockUpdates.find(x => x.key.endsWith("|" + toRollId)).nextAvailable) {
        fail("transfer_cost_stock_balance_mismatch");
      }

      const nextCostDocument = {
        ...costDocument,
        materialId,
        rolls: {
          ...costDocument.rolls,
          [fromRollId]: {
            quantity: costUpdates.source.quantity,
            remainingCostValue: costUpdates.source.remainingCostValue,
            averageUnitCost: costUpdates.source.averageUnitCost,
            revision: costUpdates.source.revision
          },
          [toRollId]: {
            quantity: costUpdates.target.quantity,
            remainingCostValue: costUpdates.target.remainingCostValue,
            averageUnitCost: costUpdates.target.averageUnitCost,
            revision: costUpdates.target.revision
          }
        },
        updatedAt: api.serverTimestamp(),
        updatedBy: session.uid
      };
      const outMovement = {
        id: outMovementId, mid: materialId, rid: fromRollId,
        t: "out", q: round2(quantity), ts: timestamp, d: day
      };
      const inMovement = {
        id: inMovementId, mid: materialId, rid: toRollId,
        t: "in", q: round2(quantity), ts: timestamp, d: day
      };
      const guardPlan = planNestedRollGuardTransitions({
        rolls: [
          {
            materialId, rollId: fromRollId, roll: source,
            ledgerAvailable: sourceAvailable, history: sourceHistory.map(snapshot => snapshot.data()).filter(Boolean)
          },
          {
            materialId, rollId: toRollId, roll: target,
            ledgerAvailable: targetAvailable, history: targetHistory.map(snapshot => snapshot.data()).filter(Boolean)
          }
        ],
        movements: [outMovement, inMovement]
      });
      const guardByRoll = new Map(guardPlan.updates.map(item => [item.rollId, item]));
      const sourceGuard = guardByRoll.get(fromRollId);
      const targetGuard = guardByRoll.get(toRollId);
      if (!sourceGuard || !targetGuard) fail("transfer_roll_guard_plan_missing");

      transaction.set(refs.cost, nextCostDocument);
      transaction.set(refs.outMovement, outMovement);
      transaction.set(refs.inMovement, inMovement);
      transaction.update(refs.source, {
        available: sourceGuard.available,
        revision: sourceGuard.revision,
        lastMovementId: sourceGuard.lastMovementId
      });
      transaction.update(refs.target, {
        available: targetGuard.available,
        revision: targetGuard.revision,
        lastMovementId: targetGuard.lastMovementId
      });
      return Object.freeze({
        transferId, materialId, quantity: round2(quantity),
        from: Object.freeze({ rollId: fromRollId, warehouse: sourceWarehouse, available: stockUpdates.find(x => x.key.endsWith("|" + fromRollId)).nextAvailable }),
        to: Object.freeze({ rollId: toRollId, warehouse: targetWarehouse, available: stockUpdates.find(x => x.key.endsWith("|" + toRollId)).nextAvailable }),
        transferredCostValue: costUpdates.transferredCostValue
      });
    });
  }

  return Object.freeze({ transfer });
}
