import {
  planRollMovement,
  planRollTransfer,
  assertRollSalePlanCurrent
} from "./roll-stock-ledger.mjs";

function fail(code) { throw Object.assign(new Error(code), { code }); }
function safeId(value, code) {
  const text = String(value ?? "");
  if (!text || text.length > 120 || text.includes("/") || text.includes("|")) fail(code || "invalid_stock_identity");
  return text;
}
export function rollBalanceDocumentId(materialId, rollId) {
  return encodeURIComponent(materialId) + "|" + encodeURIComponent(rollId);
}

/**
 * Owner-only Firestore adapter. Every balance mutation and immutable movement
 * record is committed in one transaction. It deliberately refuses to seed
 * missing balances; migration must be separately audited and approved.
 */
export function createRollStockFirestore(api, db, session) {
  if (!api || !db || !session || session.role !== "owner" ||
      typeof session.uid !== "string" || !session.uid ||
      session.workspaceId !== session.uid) fail("active_owner_session_required");
  for (const name of ["doc", "runTransaction", "serverTimestamp"]) {
    if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const root = ["workspaces", session.workspaceId];
  const balanceRef = (materialId, rollId) =>
    api.doc(db, ...root, "rollBalances", rollBalanceDocumentId(materialId, rollId));
  const movementRef = movementId => api.doc(db, ...root, "stockMovements", movementId);

  async function postMovement(args) {
    const materialId = safeId(args.materialId);
    const rollId = safeId(args.rollId);
    const movementId = safeId(args.movementId, "invalid_stock_movement_id");
    const { type } = args;
    const quantity = Number(args.quantity);
    if (!["in", "out", "adj"].includes(type) || !Number.isFinite(quantity) ||
        (type === "adj" ? quantity === 0 : quantity <= 0)) fail("invalid_roll_movement");
    const ref = movementRef(movementId);
    const balRef = balanceRef(materialId, rollId);
    return api.runTransaction(db, async transaction => {
      const [balanceSnap, movementSnap] = await Promise.all([
        transaction.get(balRef), transaction.get(ref)
      ]);
      if (movementSnap.exists()) fail("stock_movement_already_exists");
      if (!balanceSnap.exists()) fail("roll_balance_not_migrated");
      const current = balanceSnap.data();
      const key = materialId + "|" + rollId;
      const plan = planRollMovement(
        { [key]: { available: current.available, revision: current.revision } },
        { materialId, rollId, type, quantity }
      );
      const update = plan[0];
      transaction.update(balRef, {
        available: update.nextAvailable,
        revision: update.nextRevision,
        updatedAt: api.serverTimestamp(),
        updatedBy: session.uid,
        lastMovementId: movementId
      });
      transaction.set(ref, {
        movementId, operationId: movementId, balanceDocumentId: rollBalanceDocumentId(materialId, rollId), materialId, rollId, type, quantity,
        previousAvailable: update.previousAvailable, nextAvailable: update.nextAvailable,
        revision: update.nextRevision, reason: String(args.reason || "").slice(0, 240),
        actorUid: session.uid, createdAt: api.serverTimestamp()
      });
      return { movementId, available: update.nextAvailable, revision: update.nextRevision };
    });
  }

  async function transfer(args) {
    const materialId = safeId(args.materialId);
    const fromRollId = safeId(args.fromRollId);
    const toRollId = safeId(args.toRollId);
    const operationId = safeId(args.operationId, "invalid_stock_transfer_id");
    const quantity = Number(args.quantity);
    if (fromRollId === toRollId || !Number.isFinite(quantity) || quantity <= 0) {
      fail("invalid_roll_transfer");
    }
    const outId = operationId + "_out";
    const inId = operationId + "_in";
    const outRef = movementRef(outId);
    const inRef = movementRef(inId);
    const sourceRef = balanceRef(materialId, fromRollId);
    const targetRef = balanceRef(materialId, toRollId);
    return api.runTransaction(db, async transaction => {
      const [sourceSnap, targetSnap, outSnap, inSnap] = await Promise.all([
        transaction.get(sourceRef), transaction.get(targetRef),
        transaction.get(outRef), transaction.get(inRef)
      ]);
      if (outSnap.exists() || inSnap.exists()) fail("stock_transfer_already_exists");
      if (!sourceSnap.exists() || !targetSnap.exists()) fail("roll_balance_not_migrated");
      const balances = {
        [materialId + "|" + fromRollId]: sourceSnap.data(),
        [materialId + "|" + toRollId]: targetSnap.data()
      };
      const plan = planRollTransfer(balances, { materialId, fromRollId, toRollId, quantity });
      assertRollSalePlanCurrent(balances, plan);
      for (const update of plan) {
        const rollId = update.key.slice(materialId.length + 1);
        const isOut = update.type === "out";
        transaction.update(isOut ? sourceRef : targetRef, {
          available: update.nextAvailable, revision: update.nextRevision,
          updatedAt: api.serverTimestamp(), updatedBy: session.uid,
          lastMovementId: isOut ? outId : inId
        });
        transaction.set(isOut ? outRef : inRef, {
          movementId: isOut ? outId : inId, operationId,
          balanceDocumentId: rollBalanceDocumentId(materialId, rollId),
          materialId, rollId, type: update.type, quantity,
          previousAvailable: update.previousAvailable, nextAvailable: update.nextAvailable,
          revision: update.nextRevision, reason: "warehouse-transfer",
          actorUid: session.uid, createdAt: api.serverTimestamp()
        });
      }
      return {
        operationId,
        movements: plan.map(update => ({
          rollId: update.key.slice(materialId.length + 1),
          type: update.type, available: update.nextAvailable, revision: update.nextRevision
        }))
      };
    });
  }

  return Object.freeze({ postMovement, transfer });
}

if (typeof window !== "undefined") {
  window.KhushfaRollStockFirestore = Object.freeze({
    create: createRollStockFirestore,
    balanceDocumentId: rollBalanceDocumentId
  });
}
