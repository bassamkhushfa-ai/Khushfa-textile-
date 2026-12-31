/**
 * Manager-only transaction adapter for nested-store sale void/restore.
 * Candidate implementation: requires the matching candidate Firestore rules.
 */
import {
  planProductionSaleVoid,
  planProductionSaleRestore
} from "./stores-production-sale-state-plan.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id.includes("|") || id === "." || id === "..") fail(code);
  return id;
};
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();

export function createProductionSaleStateService(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.runTransaction !== "function" || typeof api.serverTimestamp !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];
  const saleRef = id => api.doc(db, ...root, "sales", id);
  const financeRef = id => api.doc(db, ...root, "privateFinanceSales", id);
  const costRef = id => api.doc(db, ...root, "privateFinanceInventory", id);
  const rollRef = (mid, rid) => api.doc(db, ...root, "inventory", mid, "rolls", rid);
  const movementRef = id => api.doc(db, ...root, "movements", id);
  const operationRef = id => api.doc(db, ...root, "saleStateOperations", id);

  async function changeSaleState({ saleId, operationId, action, timestamp, date } = {}) {
    const sid = safeId(saleId, "invalid_store_sale_id", 60);
    const oid = safeId(operationId, "invalid_store_sale_state_operation", 40);
    if (!["void", "restore"].includes(action)) fail("invalid_store_sale_state_action");
    const ts = Number(timestamp);
    if (!Number.isSafeInteger(ts) || ts <= 0) fail("invalid_store_sale_timestamp");
    const day = String(date ?? "").trim();
    if (!day || day.length > 20) fail("invalid_store_sale_date");

    return api.runTransaction(db, async transaction => {
      const [saleSnap, financeSnap, operationSnap] = await Promise.all([
        transaction.get(saleRef(sid)),
        transaction.get(financeRef(sid)),
        transaction.get(operationRef(oid))
      ]);
      if (!saleSnap.exists()) fail("store_sale_not_found");
      if (!financeSnap.exists()) fail("store_sale_private_finance_not_found");
      if (operationSnap.exists()) fail("store_sale_state_operation_already_exists");
      const sale = saleSnap.data();
      const finance = financeSnap.data();
      if (sale.id !== sid || finance.saleId !== sid) fail("store_sale_state_identity_mismatch");
      const breakdown = finance.rollCostBreakdown;
      if (!breakdown || typeof breakdown !== "object" || Array.isArray(breakdown)) {
        fail("store_sale_cost_breakdown_missing");
      }
      const entries = Object.entries(breakdown);
      if (!entries.length || entries.length > 4) fail("invalid_store_sale_cost_breakdown");
      const materialIds = [...new Set(entries.map(([, item]) =>
        safeId(item?.materialId, "invalid_store_sale_cost_material")
      ))].sort();
      const rollRefs = entries.map(([, item]) =>
        rollRef(item.materialId, safeId(item?.rollId, "invalid_store_sale_cost_roll"))
      );
      const costRefs = materialIds.map(costRef);
      const [rollSnaps, costSnaps] = await Promise.all([
        Promise.all(rollRefs.map(ref => transaction.get(ref))),
        Promise.all(costRefs.map(ref => transaction.get(ref)))
      ]);
      if (rollSnaps.some(snap => !snap.exists())) fail("store_sale_roll_not_found");
      if (costSnaps.some(snap => !snap.exists())) fail("store_sale_roll_cost_missing");
      const costByMaterial = new Map(materialIds.map((id, i) => [id, costSnaps[i].data()]));
      const balances = Object.create(null);
      const costs = Object.create(null);
      for (let i = 0; i < entries.length; i++) {
        const [key, entry] = entries[i];
        const materialId = safeId(entry.materialId, "invalid_store_sale_cost_material");
        const rollId = safeId(entry.rollId, "invalid_store_sale_cost_roll");
        if (key !== materialId + "|" + rollId) fail("invalid_store_sale_cost_key");
        const roll = rollSnaps[i].data();
        const materialCost = costByMaterial.get(materialId);
        const rollCost = materialCost.rolls?.[rollId];
        if (roll.id !== rollId || !Number.isFinite(Number(roll.available)) ||
            !Number.isSafeInteger(roll.revision) || roll.revision < 1 ||
            !rollCost || Number(rollCost.quantity) !== Number(roll.available)) {
          fail("store_sale_roll_state_mismatch");
        }
        balances[key] = { available: Number(roll.available), revision: roll.revision };
        costs[key] = { ...rollCost, materialId, rollId };
      }
      const plannerArgs = {
        sale, finance, balances, costs,
        actorUid: session.uid, timestamp: ts, date: day, operationId: oid
      };
      const plan = action === "void"
        ? planProductionSaleVoid(plannerArgs)
        : planProductionSaleRestore(plannerArgs);
      const movementRefs = plan.movements.map(item => movementRef(item.id));
      const movementSnaps = await Promise.all(movementRefs.map(ref => transaction.get(ref)));
      if (movementSnaps.some(snap => snap.exists())) fail("store_sale_state_movement_conflict");

      // All transaction reads are completed before the first write.
      transaction.update(saleRef(sid), plan.saleHeaderPatch);
      const mergedCosts = new Map();
      for (let i = 0; i < plan.stockUpdates.length; i++) {
        const update = plan.stockUpdates[i];
        const movement = plan.movements[i];
        const current = costByMaterial.get(update.materialId);
        const rolls = mergedCosts.get(update.materialId) || { ...(current.rolls || {}) };
        rolls[update.rollId] = {
          quantity: update.costQuantity,
          remainingCostValue: update.remainingCostValue,
          averageUnitCost: update.averageUnitCost,
          revision: update.nextCostRevision
        };
        mergedCosts.set(update.materialId, rolls);
        transaction.update(rollRef(update.materialId, update.rollId), {
          available: update.nextAvailable,
          revision: update.nextRevision,
          lastMovementId: movement.id
        });
        transaction.set(movementRefs[i], {
          ...movement,
          saleId: sid,
          operationId: oid,
          reason: action === "void" ? "sale-void" : "sale-restore"
        });
      }
      for (const [materialId, rolls] of mergedCosts) {
        transaction.update(costRef(materialId), {
          rolls, updatedAt: api.serverTimestamp(), updatedBy: session.uid
        });
      }
      transaction.set(operationRef(oid), {
        id: oid,
        saleId: sid,
        action,
        actorUid: session.uid,
        ts,
        d: day,
        movementIds: plan.movements.map(item => item.id)
      });
      return Object.freeze({
        saleId: sid,
        operationId: oid,
        action,
        movementIds: Object.freeze(plan.movements.map(item => item.id)),
        rollCount: plan.movements.length,
        void: plan.saleHeaderPatch.void
      });
    });
  }

  return Object.freeze({
    voidSale: args => changeSaleState({ ...args, action: "void" }),
    restoreSale: args => changeSaleState({ ...args, action: "restore" })
  });
}
