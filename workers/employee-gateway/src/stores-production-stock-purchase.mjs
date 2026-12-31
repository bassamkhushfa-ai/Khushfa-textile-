/**
 * Development-only atomic purchase adapter for guarded nested rolls.
 * Purchase header, inbound movements, roll balances and manager-private
 * weighted-average costs commit in one Firestore transaction.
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

export function createProductionStockPurchase(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  if (!api || !db || typeof api.doc !== "function" ||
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

  async function postPurchase({ purchaseId, supplier = "", date, lines } = {}) {
    const id = safeId(purchaseId, "invalid_purchase_id", 60);
    if (!Array.isArray(lines) || !lines.length || lines.length > 4) fail("invalid_purchase_lines");
    const materialIds = [...new Set(lines.map(line => safeId(line?.materialId, "invalid_purchase_material_id")))];
    const refs = {
      purchase: purchaseRef(id),
      materials: materialIds.map(materialRef),
      rolls: lines.map(line => rollRef(line.materialId, safeId(line.rollId, "invalid_purchase_roll_id"))),
      costs: materialIds.map(costRef)
    };

    return api.runTransaction(db, async transaction => {
      const snapshots = await Promise.all([
        transaction.get(refs.purchase),
        ...refs.materials.map(ref => transaction.get(ref)),
        ...refs.rolls.map(ref => transaction.get(ref)),
        ...refs.costs.map(ref => transaction.get(ref))
      ]);
      if (snapshots[0].exists()) fail("purchase_already_exists");
      const materialSnaps = snapshots.slice(1, 1 + refs.materials.length);
      const rollStart = 1 + refs.materials.length;
      const rollSnaps = snapshots.slice(rollStart, rollStart + refs.rolls.length);
      const costStart = rollStart + refs.rolls.length;
      const costSnaps = snapshots.slice(costStart, costStart + refs.costs.length);
      if (materialSnaps.some(s => !s.exists())) fail("purchase_material_not_found");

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
        return {
          ...line,
          rollExists: exists,
          currentAvailable: exists ? roll.available : 0,
          currentWarehouse: exists ? roll.warehouse : undefined,
          currentCost: exists ? materialCosts[line.rollId] : undefined
        };
      });
      const plan = planProductionStockPurchase({ purchaseId: id, supplier, date, lines: plannerLines });
      const movementRefs = plan.movements.map(movement => movementRef(movement.id));
      const movementSnaps = await Promise.all(movementRefs.map(ref => transaction.get(ref)));
      if (movementSnaps.some(s => s.exists())) fail("purchase_movement_id_conflict");

      // All reads are complete before the first write.
      for (let i = 0; i < plan.movements.length; i++) {
        const line = plannerLines[i];
        const rollSnap = rollSnaps[i];
        const movement = plan.movements[i];
        if (rollSnap.exists()) {
          const roll = rollSnap.data();
          if (roll.id !== line.rollId || !Number.isSafeInteger(roll.revision) ||
              roll.revision < 1 || Number(roll.available) !== Number(line.currentAvailable)) {
            fail("purchase_roll_balance_invalid");
          }
          transaction.update(refs.rolls[i], {
            available: Number(roll.available) + Number(movement.q),
            revision: roll.revision + 1,
            lastMovementId: movement.id
          });
        } else {
          const newRoll = plan.newRolls.find(item =>
            item.materialId === line.materialId && item.roll.id === line.rollId
          );
          if (!newRoll) fail("purchase_new_roll_plan_missing");
          transaction.set(refs.rolls[i], {
            ...newRoll.roll,
            open: 0,
            available: Number(movement.q),
            revision: 1,
            lastMovementId: movement.id
          });
        }
        transaction.set(movementRefs[i], movement);
      }

      for (const materialId of materialIds) {
        const existing = costDataByMaterial[materialId];
        const mergedRolls = { ...(existing.rolls || {}), ...(plan.costs[materialId] || {}) };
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
