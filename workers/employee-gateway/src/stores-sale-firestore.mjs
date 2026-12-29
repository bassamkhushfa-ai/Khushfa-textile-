/**
 * Stores-native manager sale posting transaction.
 *
 * The invoice, stock balances, immutable outbound movements, and private
 * remaining-cost/profit record are committed in one Firestore transaction.
 * This is intentionally manager-only until employee approval is separately
 * implemented against the same transaction protocol.
 */
import { planStoresSale } from "./stores-sale-plan.mjs";
import { assertRollSalePlanCurrent } from "./roll-stock-ledger.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 80) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id.includes("|")) fail(code);
  return id;
};

export function createStoresSaleService(api, db, session) {
  if (!api || !db || !session || session.role !== "manager" ||
      session.emailVerified !== true || typeof session.email !== "string" ||
      !session.email.trim() || typeof session.uid !== "string" || !session.uid ||
      typeof session.storeId !== "string" || !session.storeId) {
    fail("verified_active_store_manager_required");
  }
  for (const name of ["doc", "runTransaction", "serverTimestamp"]) {
    if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
  }

  const storeId = safeId(session.storeId, "invalid_store_id");
  const base = ["stores", storeId];
  const ref = (collection, id) => api.doc(db, ...base, collection, id);

  async function postSale(args = {}) {
    const saleId = safeId(args.saleId, "invalid_store_sale_id", 60);
    if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 20) {
      fail("invalid_store_sale_lines");
    }

    // Keep distinct roll writes within the Firestore Rules access-call budget.
    const distinct = new Set(args.lines.map(line =>
      safeId(line?.materialId, "invalid_store_sale_material") + "|" +
      safeId(line?.rollId, "invalid_store_sale_roll")
    ));
    if (distinct.size > 4) fail("store_sale_exceeds_atomic_roll_limit");

    const saleRef = ref("sales", saleId);
    const financeRef = ref("privateFinanceSales", saleId);
    const entries = [...distinct].sort().map(key => {
      const [materialId, rollId] = key.split("|");
      const balanceId = materialId + "|" + rollId;
      return {
        key, materialId, rollId, balanceId,
        material: ref("materials", materialId),
        balance: ref("rollBalances", balanceId),
        cost: ref("privateFinanceInventory", balanceId)
      };
    });

    return api.runTransaction(db, async transaction => {
      const [saleSnap, materialSnaps, balanceSnaps, costSnaps] = await Promise.all([
        transaction.get(saleRef),
        Promise.all(entries.map(entry => transaction.get(entry.material))),
        Promise.all(entries.map(entry => transaction.get(entry.balance))),
        Promise.all(entries.map(entry => transaction.get(entry.cost)))
      ]);
      if (saleSnap.exists()) fail("store_sale_already_exists");
      if (materialSnaps.some(snap => !snap.exists() || snap.data().active !== true)) {
        fail("store_sale_material_not_found_or_inactive");
      }

      const balances = Object.create(null);
      const costs = Object.create(null);
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        const balanceSnap = balanceSnaps[index];
        const costSnap = costSnaps[index];
        if (!balanceSnap.exists()) fail("store_sale_roll_balance_missing");
        if (!costSnap.exists()) fail("store_sale_roll_cost_missing");
        const balance = balanceSnap.data();
        const cost = costSnap.data();
        if (balance.materialId !== entry.materialId || balance.rollId !== entry.rollId ||
            !Number.isFinite(Number(balance.available)) || balance.available <= 0 ||
            !Number.isSafeInteger(balance.revision) || balance.revision < 1) {
          fail("store_sale_roll_balance_invalid");
        }
        balances[entry.key] = {
          available: Number(balance.available), revision: balance.revision
        };
        costs[entry.key] = cost;
      }

      const plan = planStoresSale({
        saleId, kind: args.kind, actorUid: session.uid,
        createdAt: Number.isSafeInteger(args.createdAt) ? args.createdAt : Date.now(),
        customerName: args.customerName || "", lines: args.lines, balances, costs
      });
      assertRollSalePlanCurrent(balances, plan.stockUpdates);

      const movementEntries = plan.stockUpdates.map((update, index) => {
        const entry = entries.find(item => item.key === update.key);
        const movementId = "sale_" + saleId + "_" + index;
        return { entry, update, movementId, movement: ref("stockMovements", movementId) };
      });
      const movementSnaps = await Promise.all(movementEntries.map(item => transaction.get(item.movement)));
      if (movementSnaps.some(snap => snap.exists())) fail("store_sale_movement_already_exists");

      const movementIds = movementEntries.map(item => item.movementId);
      const linesByMovementId = Object.create(null);
      for (const item of movementEntries) {
        linesByMovementId[item.movementId] = {
          materialId: item.entry.materialId,
          rollId: item.entry.rollId,
          quantity: item.update.quantity,
          balanceDocumentId: item.update.key,
          previousAvailable: item.update.previousAvailable,
          nextAvailable: item.update.nextAvailable,
          revision: item.update.nextRevision
        };
      }
      const stamp = api.serverTimestamp();
      transaction.set(saleRef, {
        ...plan.saleDocument,
        movementIds,
        linesByMovementId,
        createdAt: stamp,
        updatedAt: stamp
      });
      transaction.set(financeRef, {
        ...plan.privateFinanceDocument,
        createdAt: stamp,
        updatedAt: stamp
      });

      for (let index = 0; index < movementEntries.length; index += 1) {
        const item = movementEntries[index];
        const costUpdate = plan.costUpdates.find(cost => cost.key === item.update.key);
        transaction.update(item.entry.balance, {
          available: item.update.nextAvailable,
          revision: item.update.nextRevision,
          updatedAt: stamp,
          updatedBy: session.uid,
          lastMovementId: item.movementId
        });
        transaction.update(item.entry.cost, {
          quantity: costUpdate.quantity,
          remainingCostValue: costUpdate.remainingCostValue,
          averageUnitCost: costUpdate.averageUnitCost,
          revision: costUpdate.revision,
          updatedAt: stamp,
          updatedBy: session.uid
        });
        transaction.set(item.movement, {
          movementId: item.movementId,
          operationId: saleId,
          balanceDocumentId: item.update.key,
          materialId: item.entry.materialId,
          rollId: item.entry.rollId,
          type: "out",
          quantity: item.update.quantity,
          previousAvailable: item.update.previousAvailable,
          nextAvailable: item.update.nextAvailable,
          revision: item.update.nextRevision,
          reason: "sale-out",
          actorUid: session.uid,
          createdAt: stamp
        });
      }

      return Object.freeze({
        saleId,
        total: plan.saleDocument.total,
        rollCount: plan.stockUpdates.length,
        lineCount: plan.saleDocument.lines.length,
        status: "posted"
      });
    });
  }

  return Object.freeze({ postSale });
}

if (typeof window !== "undefined") {
  window.KhushfaStoresSale = Object.freeze({ create: createStoresSaleService });
}
