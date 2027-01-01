/**
 * Manager-only void/restore adapter for the deployed stores invoice schema.
 *
 * Reversals append immutable stock movements and restore the exact historical
 * cost value saved with the original sale. The deployed sale header is changed
 * only through its existing scalar "void" field.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const round = (value, places = 4) => {
  const scale = 10 ** places;
  return Math.round((value + Number.EPSILON) * scale) / scale;
};
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();

function balanceFromHistory(opening, snapshots, materialId, rollId) {
  let balance = Number(opening);
  if (!Number.isFinite(balance) || balance < 0) fail("sale_reversal_opening_balance_invalid");
  for (const snapshot of snapshots) {
    if (!snapshot.exists()) continue;
    const movement = snapshot.data() || {};
    if (movement.mid !== materialId || movement.rid !== rollId) continue;
    if (movement.id !== snapshot.id || !["in", "out", "adj"].includes(movement.t)) {
      fail("sale_reversal_movement_schema_invalid");
    }
    const quantity = Number(movement.q);
    if (!Number.isFinite(quantity) || quantity === 0 ||
        (movement.t !== "adj" && quantity < 0)) fail("sale_reversal_movement_quantity_invalid");
    balance += movement.t === "out" ? -quantity : quantity;
  }
  balance = round(balance, 2);
  if (balance < 0) fail("sale_reversal_history_oversold");
  return balance;
}

export function createDeployedSchemaSaleReversal(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.collection !== "function" || typeof api.where !== "function" ||
      typeof api.query !== "function" || typeof api.getDocs !== "function" ||
      typeof api.runTransaction !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];
  const saleRef = id => api.doc(db, ...root, "sales", id);
  const lineRef = (sid, lid) => api.doc(db, ...root, "sales", sid, "lines", lid);
  const materialRef = id => api.doc(db, ...root, "inventory", id);
  const rollRef = (mid, rid) => api.doc(db, ...root, "inventory", mid, "rolls", rid);
  const costRef = mid => api.doc(db, ...root, "privateFinanceInventory", mid);
  const financeRef = id => api.doc(db, ...root, "privateFinanceSales", id);
  const movementRef = id => api.doc(db, ...root, "movements", id);
  const movementCollection = api.collection(db, ...root, "movements");

  async function reverseSale({ saleId: rawSaleId, operation } = {}) {
    const saleId = safeId(rawSaleId, "invalid_store_sale_id", 60);
    if (!["void", "restore"].includes(operation)) fail("invalid_sale_reversal_operation");
    const saleLines = await api.getDocs(api.collection(db, ...root, "sales", saleId, "lines"));
    const lineDocs = [...(saleLines.docs || [])].sort((a, b) =>
      a.id.localeCompare(b.id, undefined, { numeric: true })
    );
    if (!lineDocs.length || lineDocs.length > 20) fail("sale_reversal_lines_invalid");
    const normalized = lineDocs.map(snapshot => {
      const line = snapshot.data() || {};
      const materialId = safeId(line.mid, "sale_reversal_material_invalid");
      const rollId = safeId(line.rid, "sale_reversal_roll_invalid");
      const quantity = Number(line.q);
      if (line.external === true || !Number.isFinite(quantity) || quantity <= 0) {
        fail("sale_reversal_external_or_invalid_line");
      }
      return { lineId: snapshot.id, materialId, rollId, quantity: round(quantity, 2) };
    });
    const keyQuantities = new Map();
    for (const line of normalized) {
      const key = line.materialId + "|" + line.rollId;
      keyQuantities.set(key, round((keyQuantities.get(key) || 0) + line.quantity, 2));
    }
    const keys = [...keyQuantities.keys()].sort();
    if (keys.length > 4) fail("sale_reversal_exceeds_atomic_roll_limit");
    const materials = [...new Set(keys.map(key => key.split("|")[0]))].sort();
    const queried = await api.getDocs(api.query(
      movementCollection, api.where("mid", "in", materials)
    ));
    const relevant = (queried.docs || []).filter(snapshot => {
      const movement = snapshot.data() || {};
      return keyQuantities.has(String(movement.mid) + "|" + String(movement.rid));
    });
    if (relevant.length > 400) fail("sale_reversal_history_too_large");
    const movementRefs = relevant.map(snapshot => movementRef(snapshot.id));
    const materialsRefs = materials.map(materialRef);
    const costsRefs = materials.map(costRef);
    const rollsRefs = keys.map(key => {
      const [mid, ...rid] = key.split("|");
      return rollRef(mid, rid.join("|"));
    });
    const existingMovementIds = new Set(relevant.map(snapshot => snapshot.id));
    const originalMovementIds = keys.map((key, index) => "sale_" + saleId + "_" + index);
    const operationBase = (kind, index) => kind + "_" + saleId + "_" + index;
    const latestOperationId = base => {
      let latest = existingMovementIds.has(base) ? base : null;
      let latestSequence = latest ? 1 : 0;
      for (const id of existingMovementIds) {
        if (!id.startsWith(base + "_")) continue;
        const suffix = id.slice(base.length + 1);
        if (!/^\d+$/.test(suffix)) continue;
        const sequence = Number(suffix);
        if (Number.isSafeInteger(sequence) && sequence > latestSequence) {
          latest = id;
          latestSequence = sequence;
        }
      }
      return latest;
    };
    const nextOperationId = base => {
      if (!existingMovementIds.has(base)) {
        existingMovementIds.add(base);
        return base;
      }
      let sequence = 2;
      while (existingMovementIds.has(base + "_" + sequence)) sequence++;
      const id = base + "_" + sequence;
      existingMovementIds.add(id);
      return id;
    };
    const prerequisiteMovementIds = keys.map((key, index) =>
      operation === "void"
        ? originalMovementIds[index]
        : (latestOperationId(operationBase("void", index)) || operationBase("void", index))
    );
    const missingPrerequisiteMovement = operation === "restore" &&
      keys.some((key, index) => !latestOperationId(operationBase("void", index)));
    const operationMovementIds = keys.map((key, index) =>
      nextOperationId(operationBase(operation, index))
    );
    const prerequisiteRefs = prerequisiteMovementIds.map(movementRef);
    const operationRefs = operationMovementIds.map(movementRef);
    const refs = [
      saleRef(saleId),
      ...lineDocs.map(snapshot => lineRef(saleId, snapshot.id)),
      financeRef(saleId),
      ...materialsRefs, ...rollsRefs, ...costsRefs,
      ...movementRefs, ...prerequisiteRefs, ...operationRefs
    ];

    return api.runTransaction(db, async transaction => {
      const snapshots = await Promise.all(refs.map(ref => transaction.get(ref)));
      let cursor = 0;
      const saleSnapshot = snapshots[cursor++];
      const currentLineSnapshots = snapshots.slice(cursor, cursor += lineDocs.length);
      const financeSnapshot = snapshots[cursor++];
      const materialSnapshots = snapshots.slice(cursor, cursor += materialsRefs.length);
      const rollSnapshots = snapshots.slice(cursor, cursor += rollsRefs.length);
      const costSnapshots = snapshots.slice(cursor, cursor += costsRefs.length);
      const historySnapshots = snapshots.slice(cursor, cursor += movementRefs.length);
      const prerequisiteSnapshots = snapshots.slice(cursor, cursor += prerequisiteRefs.length);
      const operationSnapshots = snapshots.slice(cursor);
      if (!saleSnapshot.exists()) fail("store_sale_not_found");
      const sale = saleSnapshot.data() || {};
      if (sale.id !== saleId || !["retail", "wholesale"].includes(sale.kind ?? sale.type)) {
        fail("sale_reversal_header_invalid");
      }
      if (operation === "void" && sale.void === true) fail("store_sale_already_void");
      if (operation === "restore" && sale.void !== true) fail("store_sale_not_void");
      if (missingPrerequisiteMovement) fail("sale_reversal_original_movement_missing");
      if (currentLineSnapshots.some(snapshot => !snapshot.exists())) fail("sale_reversal_line_missing");
      for (let i = 0; i < currentLineSnapshots.length; i++) {
        const raw = currentLineSnapshots[i].data() || {};
        const expected = normalized[i];
        if (raw.mid !== expected.materialId || raw.rid !== expected.rollId ||
            Number(raw.q) !== expected.quantity) fail("sale_reversal_line_changed");
      }
      if (!financeSnapshot.exists()) fail("sale_reversal_private_cost_missing");
      if (materialSnapshots.some(snapshot => !snapshot.exists()) ||
          rollSnapshots.some(snapshot => !snapshot.exists()) ||
          costSnapshots.some(snapshot => !snapshot.exists())) {
        fail("sale_reversal_stock_or_cost_document_missing");
      }
      if (operationSnapshots.some(snapshot => snapshot.exists())) {
        fail("sale_reversal_operation_already_exists");
      }
      const finance = financeSnapshot.data() || {};
      const breakdown = finance.rollCostBreakdown;
      if (finance.saleId !== saleId ||
          !Number.isFinite(Number(finance.costOfGoods)) || Number(finance.costOfGoods) < 0 ||
          !breakdown || typeof breakdown !== "object" || Array.isArray(breakdown)) {
        fail("sale_reversal_cost_breakdown_invalid");
      }
      const breakdownEntries = Object.entries(breakdown);
      const breakdownTotal = round(breakdownEntries.reduce((sum, [, item]) => {
        const value = Number(item && item.deductedCostValue);
        return sum + (Number.isFinite(value) && value >= 0 ? value : NaN);
      }, 0), 4);
      if (breakdownEntries.length !== keys.length ||
          !Number.isFinite(breakdownTotal) ||
          Math.abs(breakdownTotal - Number(finance.costOfGoods)) > 0.0001 ||
          breakdownEntries.some(([key]) => !keyQuantities.has(key))) {
        fail("sale_reversal_cost_breakdown_mismatch");
      }
      const materialById = new Map(materials.map((id, i) => [id, materialSnapshots[i].data()]));
      const costByMaterial = new Map(materials.map((id, i) => [id, costSnapshots[i].data()]));
      const movementsByRoll = new Map();
      for (const snapshot of historySnapshots) {
        if (!snapshot.exists()) continue;
        const movement = snapshot.data() || {};
        const key = String(movement.mid) + "|" + String(movement.rid);
        if (!movementsByRoll.has(key)) movementsByRoll.set(key, []);
        movementsByRoll.get(key).push(snapshot);
      }
      const updatesByMaterial = new Map();
      const timestamp = Number(sale.ts);
      const date = String(sale.d || "");
      if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || !date) {
        fail("sale_reversal_invoice_date_invalid");
      }

      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const [materialId, ...rollParts] = key.split("|");
        const rollId = rollParts.join("|");
        const material = materialById.get(materialId);
        const roll = rollSnapshots[i].data() || {};
        if (material.id !== materialId || roll.id !== rollId ||
            !Number.isFinite(Number(roll.open)) || Number(roll.open) < 0) {
          fail("sale_reversal_roll_schema_invalid");
        }
        const history = movementsByRoll.get(key) || [];
        const available = balanceFromHistory(roll.open, history, materialId, rollId);
        const costDoc = costByMaterial.get(materialId);
        const currentCost = costDoc.rolls?.[rollId];
        if (costDoc.materialId !== materialId ||
            !currentCost || Number(currentCost.quantity) !== available ||
            !Number.isSafeInteger(currentCost.revision) || currentCost.revision < 1 ||
            !Number.isFinite(Number(currentCost.remainingCostValue)) ||
            Number(currentCost.remainingCostValue) < 0) {
          fail("sale_reversal_roll_cost_mismatch");
        }
        const historicalCost = breakdown[key];
        const quantity = keyQuantities.get(key);
        if (!historicalCost || historicalCost.materialId !== materialId ||
            historicalCost.rollId !== rollId ||
            Number(historicalCost.quantity) !== quantity ||
            !Number.isFinite(Number(historicalCost.deductedCostValue)) ||
            Number(historicalCost.deductedCostValue) < 0) {
          fail("sale_reversal_historical_cost_invalid");
        }
        const prerequisite = prerequisiteSnapshots[i];
        if (!prerequisite.exists()) fail("sale_reversal_original_movement_missing");
        const priorMovement = prerequisite.data() || {};
        const expectedPriorType = operation === "void" ? "out" : "in";
        if (priorMovement.id !== prerequisiteMovementIds[i] ||
            priorMovement.mid !== materialId || priorMovement.rid !== rollId ||
            priorMovement.t !== expectedPriorType || Number(priorMovement.q) !== quantity) {
          fail("sale_reversal_original_movement_mismatch");
        }
        const nextQuantity = round(
          available + (operation === "void" ? quantity : -quantity), 2
        );
        const nextValue = round(
          Number(currentCost.remainingCostValue) +
          (operation === "void" ? 1 : -1) * Number(historicalCost.deductedCostValue), 4
        );
        if (nextQuantity < 0 || nextValue < -0.0001 ||
            (operation === "restore" && nextQuantity < 0)) {
          fail("sale_restore_insufficient_stock_or_cost");
        }
        const normalizedValue = Math.max(0, nextValue);
        const averageUnitCost = nextQuantity > 0 ? round(normalizedValue / nextQuantity, 4) : 0;
        const rolls = updatesByMaterial.get(materialId) ||
          { ...(costDoc.rolls || {}) };
        rolls[rollId] = {
          quantity: nextQuantity,
          remainingCostValue: normalizedValue,
          averageUnitCost,
          revision: currentCost.revision + 1
        };
        updatesByMaterial.set(materialId, rolls);
      }

      // Every read is complete before any write begins.
      for (let i = 0; i < keys.length; i++) {
        const [materialId, ...rollParts] = keys[i].split("|");
        const rollId = rollParts.join("|");
        transaction.set(operationRefs[i], {
          id: operationMovementIds[i], mid: materialId, rid: rollId,
          t: operation === "void" ? "in" : "out",
          q: keyQuantities.get(keys[i]), ts: timestamp, d: date
        });
      }
      for (const [materialId, rolls] of updatesByMaterial) {
        const old = costByMaterial.get(materialId);
        transaction.set(costRef(materialId), {
          ...old, materialId, rolls, updatedAt: api.serverTimestamp?.() ?? timestamp,
          updatedBy: session.uid
        });
      }
      transaction.update(saleRef(saleId), { void: operation === "void" });
      return Object.freeze({
        saleId, operation, status: operation === "void" ? "void" : "posted",
        rollCount: keys.length, lineCount: normalized.length,
        quantity: round([...keyQuantities.values()].reduce((sum, value) => sum + value, 0), 2)
      });
    });
  }

  return Object.freeze({
    voidSale: ({ saleId } = {}) => reverseSale({ saleId, operation: "void" }),
    restoreSale: ({ saleId } = {}) => reverseSale({ saleId, operation: "restore" })
  });
}
