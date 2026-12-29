/**
 * Fresh opening stocktake for stores/{storeId}.
 * Creates canonical balances and immutable inbound movements atomically.
 * It never imports legacy stock, invoices, purchases, or customer balances.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };

function safeId(value, code) {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id.includes("|")) fail(code);
  return id;
}

export function openingStocktakeBalanceId(materialId, rollId) {
  return encodeURIComponent(materialId) + "|" + encodeURIComponent(rollId);
}

export function planOpeningStocktake({ stocktakeId, lines } = {}) {
  const id = safeId(stocktakeId, "invalid_opening_stocktake_id");
  if (id.length > 60 || !Array.isArray(lines) || !lines.length || lines.length > 100) {
    fail("invalid_opening_stocktake_lines");
  }
  const seen = new Set();
  const planned = lines.map((line, index) => {
    const materialId = safeId(line?.materialId, "invalid_opening_material_id");
    const rollId = safeId(line?.rollId, "invalid_opening_roll_id");
    const quantity = Number(line?.quantity);
    const warehouse = String(line?.warehouse ?? "");
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
      fail("invalid_opening_stock_quantity");
    }
    if (warehouse && !["1", "2", "3"].includes(warehouse)) fail("invalid_opening_warehouse");
    const key = materialId + "|" + rollId;
    if (seen.has(key)) fail("duplicate_opening_roll");
    seen.add(key);
    const movementId = "opening_" + id + "_" + index;
    if (movementId.length > 120) fail("invalid_opening_stocktake_id");
    return Object.freeze({
      materialId, rollId, quantity: Math.round(quantity * 100) / 100,
      warehouse: warehouse || null, movementId,
      balanceId: openingStocktakeBalanceId(materialId, rollId)
    });
  });
  return Object.freeze({ stocktakeId: id, lines: Object.freeze(planned) });
}

export function createStoresOpeningStocktake(api, db, session) {
  if (!api || !db || !session || session.role !== "manager" ||
      session.emailVerified !== true || typeof session.email !== "string" ||
      !session.email.trim() || typeof session.uid !== "string" || !session.uid ||
      typeof session.storeId !== "string" || !session.storeId) {
    fail("verified_active_store_manager_required");
  }
  for (const name of ["doc", "runTransaction", "serverTimestamp"]) {
    if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const root = ["stores", safeId(session.storeId, "invalid_store_id")];
  const balanceRef = line => api.doc(db, ...root, "rollBalances", line.balanceId);
  const movementRef = line => api.doc(db, ...root, "stockMovements", line.movementId);
  const stocktakeRef = id => api.doc(db, ...root, "openingStocktakes", id);

  async function createOpeningStocktake(args) {
    const plan = planOpeningStocktake(args);
    const documentRef = stocktakeRef(plan.stocktakeId);
    const entries = plan.lines.map(line => ({
      line, balance: balanceRef(line), movement: movementRef(line)
    }));
    return api.runTransaction(db, async transaction => {
      const [stocktakeSnap, balanceSnaps, movementSnaps] = await Promise.all([
        transaction.get(documentRef),
        Promise.all(entries.map(entry => transaction.get(entry.balance))),
        Promise.all(entries.map(entry => transaction.get(entry.movement)))
      ]);
      if (stocktakeSnap.exists()) fail("opening_stocktake_already_exists");
      if (balanceSnaps.some(snap => snap.exists())) fail("opening_roll_balance_already_exists");
      if (movementSnaps.some(snap => snap.exists())) fail("opening_stock_movement_already_exists");

      const movementIds = [];
      const linesByMovementId = {};
      for (const entry of entries) {
        const { line } = entry;
        transaction.set(entry.balance, {
          materialId: line.materialId, rollId: line.rollId,
          available: line.quantity, revision: 1,
          warehouse: line.warehouse,
          updatedAt: api.serverTimestamp(), updatedBy: session.uid,
          lastMovementId: line.movementId
        });
        transaction.set(entry.movement, {
          movementId: line.movementId, operationId: plan.stocktakeId,
          balanceDocumentId: line.balanceId,
          materialId: line.materialId, rollId: line.rollId,
          type: "in", quantity: line.quantity,
          previousAvailable: 0, nextAvailable: line.quantity, revision: 1,
          reason: "opening-stocktake", actorUid: session.uid,
          createdAt: api.serverTimestamp()
        });
        movementIds.push(line.movementId);
        linesByMovementId[line.movementId] = {
          materialId: line.materialId, rollId: line.rollId,
          quantity: line.quantity, warehouse: line.warehouse
        };
      }
      transaction.set(documentRef, {
        stocktakeId: plan.stocktakeId, actorUid: session.uid,
        movementIds, linesByMovementId, status: "posted",
        createdAt: api.serverTimestamp()
      });
      return { stocktakeId: plan.stocktakeId, movementIds, rollCount: entries.length };
    });
  }

  return Object.freeze({ createOpeningStocktake });
}
