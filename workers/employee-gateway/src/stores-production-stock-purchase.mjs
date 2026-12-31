/**
 * Atomic purchase adapter compatible with the currently deployed stores schema.
 * Existing roll documents are never balance-mutated: stock increases only through
 * an immutable-shape inbound movement. New rolls use only id/name/open/warehouse.
 * Weighted-average cost remains in manager-private privateFinanceInventory.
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

function movementBalance(opening, movements, materialId, rollId) {
  let balance = Number(opening);
  if (!Number.isFinite(balance) || balance < 0) fail("purchase_roll_opening_invalid");
  for (const snapshot of movements) {
    const item = snapshot.data() || {};
    if (item.mid !== materialId || item.rid !== rollId) continue;
    if (item.id !== snapshot.id || !["in", "out", "adj"].includes(item.t)) {
      fail("purchase_movement_schema_invalid");
    }
    const quantity = Number(item.q);
    if (!Number.isFinite(quantity) || quantity === 0 ||
        (item.t !== "adj" && quantity < 0)) fail("purchase_movement_quantity_invalid");
    balance += item.t === "out" ? -quantity : quantity;
  }
  balance = round2(balance);
  if (balance < 0) fail("purchase_roll_history_oversold");
  return balance;
}

export function createProductionStockPurchase(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.collection !== "function" || typeof api.runTransaction !== "function" ||
      typeof api.serverTimestamp !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];
  const materialRef = id => api.doc(db, ...root, "inventory", id);
  const rollRef = (mid, rid) => api.doc(db, ...root, "inventory", mid, "rolls", rid);
  const costRef = mid => api.doc(db, ...root, "privateFinanceInventory", mid);
  const movementRef = id => api.doc(db, ...root, "movements", id);
  const purchaseRef = id => api.doc(db, ...root, "purchases", id);
  const movementsQuery = api.collection(db, ...root, "movements");

  async function postPurchase({ purchaseId, supplier = "", date, lines } = {}) {
    const id = safeId(purchaseId, "invalid_purchase_id", 60);
    if (!Array.isArray(lines) || !lines.length || lines.length > 4) fail("invalid_purchase_lines");
    const materialIds = [...new Set(lines.map(line =>
      safeId(line?.materialId, "invalid_purchase_material_id")
    ))];
    const refs = {
      purchase: purchaseRef(id),
      materials: materialIds.map(materialRef),
      rolls: lines.map(line => rollRef(
        safeId(line?.materialId, "invalid_purchase_material_id"),
        safeId(line?.rollId, "invalid_purchase_roll_id")
      )),
      costs: materialIds.map(costRef)
    };

    return api.runTransaction(db, async transaction => {
      const snapshots = await Promise.all([
        transaction.get(refs.purchase),
        ...refs.materials.map(ref => transaction.get(ref)),
        ...refs.rolls.map(ref => transaction.get(ref)),
        ...refs.costs.map(ref => transaction.get(ref)),
        transaction.get(movementsQuery)
      ]);
      if (snapshots[0].exists()) fail("purchase_already_exists");
      const materialSnaps = snapshots.slice(1, 1 + refs.materials.length);
      const rollStart = 1 + refs.materials.length;
      const rollSnaps = snapshots.slice(rollStart, rollStart + refs.rolls.length);
      const costStart = rollStart + refs.rolls.length;
      const costSnaps = snapshots.slice(costStart, costStart + refs.costs.length);
      const movementSnapshot = snapshots[snapshots.length - 1];
      const movementDocs = movementSnapshot.docs || [];
      if (materialSnaps.some(snapshot => !snapshot.exists())) fail("purchase_material_not_found");

      const materialIndex = new Map(materialIds.map((value, index) => [value, index]));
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
        const available = exists
          ? movementBalance(roll.open, movementDocs, line.materialId, line.rollId)
          : 0;
        return {
          ...line,
          rollExists: exists,
          currentAvailable: available,
          currentWarehouse: exists ? String(roll.warehouse) : undefined,
          currentCost: exists ? materialCosts[line.rollId] : undefined
        };
      });
      const plan = planProductionStockPurchase({
        purchaseId: id, supplier, date, lines: plannerLines
      });
      const existingMovementIds = new Set(movementDocs.map(snapshot => snapshot.id));
      for (const movement of plan.movements) {
        if (existingMovementIds.has(movement.id)) fail("purchase_movement_id_conflict");
      }

      // All transaction reads are complete before the first write.
      for (let i = 0; i < plan.movements.length; i++) {
        const line = plannerLines[i];
        const rollSnap = rollSnaps[i];
        const movement = plan.movements[i];
        if (!rollSnap.exists()) {
          const newRoll = plan.newRolls.find(item =>
            item.materialId === line.materialId && item.roll.id === line.rollId
          );
          if (!newRoll) fail("purchase_new_roll_plan_missing");
          // Exact deployed roll schema: no available/revision/lastMovementId.
          transaction.set(refs.rolls[i], {
            id: newRoll.roll.id,
            name: newRoll.roll.name,
            open: 0,
            warehouse: newRoll.roll.warehouse
          });
        }
        transaction.set(movementRef(movement.id), movement);
      }

      for (const materialId of materialIds) {
        const existing = costDataByMaterial[materialId];
        const mergedRolls = {
          ...(existing.rolls || {}),
          ...(plan.costs[materialId] || {})
        };
        transaction.set(costRef(materialId), {
          ...existing,
          materialId,
          rolls: mergedRolls,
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
