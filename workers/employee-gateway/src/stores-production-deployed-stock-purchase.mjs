/**
 * Deployed-schema purchase transaction.
 *
 * It never writes guarded balance fields to roll documents. Existing balances
 * are derived from opening quantity plus immutable movements. Movement query
 * results are re-read by document reference inside the transaction; the private
 * cost document also serializes all migrated stock writers.
 *
 * Do not enable this writer in the manager UI until every stock writer has been
 * migrated to update privateFinanceInventory atomically with its movement.
 */
import { planProductionStockPurchase } from "./stores-production-stock-purchase-plan.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;

function movementBalance(opening, snapshots, materialId, rollId) {
  let balance = Number(opening);
  if (!Number.isFinite(balance) || balance < 0) fail("purchase_roll_opening_invalid");
  for (const snapshot of snapshots) {
    if (!snapshot.exists()) continue;
    const movement = snapshot.data() || {};
    if (movement.mid !== materialId || movement.rid !== rollId) continue;
    if (movement.id !== snapshot.id || !["in", "out", "adj"].includes(movement.t)) {
      fail("purchase_movement_schema_invalid");
    }
    const quantity = Number(movement.q);
    if (!Number.isFinite(quantity) || quantity === 0 ||
        (movement.t !== "adj" && quantity < 0)) fail("purchase_movement_quantity_invalid");
    balance += movement.t === "out" ? -quantity : quantity;
  }
  balance = round2(balance);
  if (balance < 0) fail("purchase_roll_history_oversold");
  return balance;
}

export function createDeployedSchemaStockPurchase(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.collection !== "function" || typeof api.where !== "function" ||
      typeof api.query !== "function" || typeof api.getDocs !== "function" ||
      typeof api.runTransaction !== "function" || typeof api.serverTimestamp !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];
  const materialRef = id => api.doc(db, ...root, "inventory", id);
  const rollRef = (mid, rid) => api.doc(db, ...root, "inventory", mid, "rolls", rid);
  const costRef = mid => api.doc(db, ...root, "privateFinanceInventory", mid);
  const movementRef = id => api.doc(db, ...root, "movements", id);
  const purchaseRef = id => api.doc(db, ...root, "purchases", id);
  const movementCollection = api.collection(db, ...root, "movements");

  async function postPurchase({ purchaseId, supplier = "", date, lines } = {}) {
    const id = safeId(purchaseId, "invalid_purchase_id", 60);
    if (!Array.isArray(lines) || !lines.length || lines.length > 4) fail("invalid_purchase_lines");
    const materialIds = [...new Set(lines.map(line =>
      safeId(line?.materialId, "invalid_purchase_material_id")
    ))];
    const query = api.query(movementCollection, api.where("mid", "in", materialIds));
    const queried = await api.getDocs(query);
    const relevantMovementDocs = (queried.docs || []).filter(snapshot => {
      const movement = snapshot.data() || {};
      return lines.some(line => line.materialId === movement.mid && line.rollId === movement.rid);
    });
    if (relevantMovementDocs.length > 400) fail("purchase_movement_history_too_large_for_atomic_transaction");

    const refs = {
      purchase: purchaseRef(id),
      materials: materialIds.map(materialRef),
      rolls: lines.map(line => rollRef(
        safeId(line.materialId, "invalid_purchase_material_id"),
        safeId(line.rollId, "invalid_purchase_roll_id")
      )),
      costs: materialIds.map(costRef),
      queriedMovements: relevantMovementDocs.map(snapshot => movementRef(snapshot.id))
    };

    return api.runTransaction(db, async transaction => {
      const snapshots = await Promise.all([
        transaction.get(refs.purchase),
        ...refs.materials.map(ref => transaction.get(ref)),
        ...refs.rolls.map(ref => transaction.get(ref)),
        ...refs.costs.map(ref => transaction.get(ref)),
        ...refs.queriedMovements.map(ref => transaction.get(ref))
      ]);
      if (snapshots[0].exists()) fail("purchase_already_exists");
      const materialSnaps = snapshots.slice(1, 1 + refs.materials.length);
      const rollStart = 1 + refs.materials.length;
      const rollSnaps = snapshots.slice(rollStart, rollStart + refs.rolls.length);
      const costStart = rollStart + refs.rolls.length;
      const costSnaps = snapshots.slice(costStart, costStart + refs.costs.length);
      const movementStart = costStart + refs.costs.length;
      const movementSnaps = snapshots.slice(movementStart);
      if (materialSnaps.some(snapshot => !snapshot.exists())) fail("purchase_material_not_found");

      const costDataByMaterial = Object.create(null);
      for (let i = 0; i < materialIds.length; i++) {
        costDataByMaterial[materialIds[i]] = costSnaps[i].exists() ? costSnaps[i].data() : {};
      }
      const plannerLines = lines.map((line, index) => {
        const rollSnap = rollSnaps[index];
        const exists = rollSnap.exists();
        const roll = exists ? rollSnap.data() : null;
        const materialCosts = costDataByMaterial[line.materialId]?.rolls || {};
        if (exists && (roll.id !== line.rollId || typeof roll.name !== "string" ||
            !Number.isFinite(Number(roll.open)) || Number(roll.open) < 0 ||
            !["1", "2", "3"].includes(String(roll.warehouse)))) {
          fail("purchase_roll_schema_invalid");
        }
        const history = movementSnaps.filter(snapshot => {
          if (!snapshot.exists()) return false;
          const movement = snapshot.data() || {};
          return movement.mid === line.materialId && movement.rid === line.rollId;
        });
        const available = exists ? movementBalance(roll.open, history, line.materialId, line.rollId) : 0;
        return {
          ...line,
          rollExists: exists,
          currentAvailable: available,
          currentWarehouse: exists ? String(roll.warehouse) : undefined,
          currentCost: exists ? materialCosts[line.rollId] : undefined
        };
      });
      const plan = planProductionStockPurchase({ purchaseId: id, supplier, date, lines: plannerLines });
      const existingMovementIds = new Set(movementSnaps.filter(snapshot => snapshot.exists()).map(snapshot => snapshot.id));
      for (const movement of plan.movements) {
        if (existingMovementIds.has(movement.id)) fail("purchase_movement_id_conflict");
      }

      // All transaction reads are complete before the first write.
      for (let i = 0; i < plan.movements.length; i++) {
        const line = plannerLines[i];
        if (!rollSnaps[i].exists()) {
          const newRoll = plan.newRolls.find(item =>
            item.materialId === line.materialId && item.roll.id === line.rollId
          );
          if (!newRoll) fail("purchase_new_roll_plan_missing");
          // Exact deployed schema only: id/name/open/warehouse.
          transaction.set(refs.rolls[i], {
            id: newRoll.roll.id,
            name: newRoll.roll.name,
            open: 0,
            warehouse: newRoll.roll.warehouse
          });
        }
        transaction.set(movementRef(plan.movements[i].id), plan.movements[i]);
      }

      for (const materialId of materialIds) {
        const existing = costDataByMaterial[materialId];
        transaction.set(costRef(materialId), {
          ...existing,
          materialId,
          rolls: { ...(existing.rolls || {}), ...(plan.costs[materialId] || {}) },
          updatedAt: api.serverTimestamp(),
          updatedBy: session.uid
        });
      }
      transaction.set(refs.purchase, plan.purchase);
      return Object.freeze({
        purchaseId: id,
        totalQuantity: plan.totalQuantity,
        movementIds: Object.freeze(plan.movements.map(item => item.id)),
        rollCount: plan.movements.length
      });
    });
  }

  return Object.freeze({ postPurchase });
}
