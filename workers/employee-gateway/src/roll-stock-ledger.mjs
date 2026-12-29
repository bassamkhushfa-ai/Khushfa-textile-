/**
 * Pure legacy roll-balance reconstruction and sale allocation planner.
 * This is a tested calculation core only; it does not perform Firestore I/O.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const keyOf = (materialId, rollId) => `${String(materialId)}|${String(rollId || "")}`;

/**
 * Extracts the exact stock-related arrays from a KHUSHFA JSON backup.
 * This is a read-only adapter: it does not mutate the backup or write data.
 */
export function extractLegacyStockSnapshotFromBackup(backup) {
  if (!backup || typeof backup !== "object" || Array.isArray(backup) ||
      backup.app !== "khushfa-measure" ||
      !Array.isArray(backup.stk) || !Array.isArray(backup.mov) || !Array.isArray(backup.sal)) {
    fail("invalid_khushfa_backup_stock_snapshot");
  }
  return Object.freeze({
    materials: Object.freeze(backup.stk.slice()),
    movements: Object.freeze(backup.mov.slice()),
    sales: Object.freeze(backup.sal.slice())
  });
}

export function parseStockQuantity(value) {
  const normalized = String(value ?? "").trim()
    .replace(/[٠-٩۰-۹]/g, digit => {
      const code = digit.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    })
    .replace(/٫/g, ".").replace(/,/g, ".");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}

/**
 * Mirrors js/inventory-core.js: opening quantity + movements (out is negative;
 * in/adj use their signed quantity) - all non-void sale line quantities.
 */
export function reconstructLegacyRollBalances({ materials = [], movements = [], sales = [] } = {}) {
  const balances = Object.create(null);
  for (const material of materials) {
    if (!material || material.external) continue;
    for (const roll of Array.isArray(material.rolls) ? material.rolls : []) {
      if (!roll || roll.id == null) continue;
      const key = keyOf(material.id, roll.id);
      if (Object.hasOwn(balances, key)) fail("duplicate_roll_identity");
      balances[key] = parseStockQuantity(roll.open);
    }
  }
  for (const movement of movements) {
    if (!movement) continue;
    const key = keyOf(movement.mid, movement.rid);
    if (!Object.hasOwn(balances, key)) continue;
    const quantity = parseStockQuantity(movement.q);
    balances[key] += movement.t === "out" ? -quantity : quantity;
  }
  for (const sale of sales) {
    if (!sale || sale.void) continue;
    for (const line of Array.isArray(sale.lines) ? sale.lines : []) {
      if (!line || line.external) continue;
      const key = keyOf(line.mid, line.rid);
      if (Object.hasOwn(balances, key)) balances[key] -= parseStockQuantity(line.q);
    }
  }
  for (const key of Object.keys(balances)) {
    balances[key] = Math.round((balances[key] + Number.EPSILON) * 100) / 100;
  }
  return Object.freeze({ ...balances });
}

/**
 * Creates deterministic per-roll updates for a transaction to commit.
 * The caller MUST read every referenced balance/revision document again
 * inside one Firestore transaction and require revision === expectedRevision.
 */
export function planRollSale(balanceDocuments, lines) {
  if (!balanceDocuments || typeof balanceDocuments !== "object" || !Array.isArray(lines) || !lines.length) {
    fail("invalid_roll_sale");
  }
  const totals = new Map();
  for (const line of lines) {
    const materialId = String(line?.materialId || "");
    const rollId = String(line?.rollId || "");
    const quantity = Number(line?.quantity);
    if (!materialId || !rollId || !Number.isFinite(quantity) || quantity <= 0) fail("invalid_roll_sale_line");
    const key = keyOf(materialId, rollId);
    totals.set(key, Math.round(((totals.get(key) || 0) + quantity) * 100) / 100);
  }
  const updates = [];
  for (const [key, quantity] of [...totals.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const current = balanceDocuments[key];
    if (!current || !Number.isFinite(current.available) || !Number.isSafeInteger(current.revision) || current.revision < 0) {
      fail("missing_or_invalid_roll_balance");
    }
    const available = Math.round(current.available * 100) / 100;
    if (quantity > available + 0.0001) fail("insufficient_roll_stock");
    updates.push(Object.freeze({
      key,
      quantity,
      expectedRevision: current.revision,
      nextRevision: current.revision + 1,
      previousAvailable: available,
      nextAvailable: Math.round((available - quantity) * 100) / 100
    }));
  }
  return Object.freeze(updates);
}


/**
 * Build a read-only, deterministic migration plan from a frozen legacy snapshot.
 * Existing balance documents are compared, never overwritten. The caller must
 * review this report before any separate migration transaction is implemented.
 */
export function planLegacyRollBalanceMigration(snapshot, existingBalances = {}) {
  if (!snapshot || typeof snapshot !== "object" || !Array.isArray(snapshot.materials) ||
      !Array.isArray(snapshot.movements) || !Array.isArray(snapshot.sales) ||
      !existingBalances || typeof existingBalances !== "object" || Array.isArray(existingBalances)) {
    fail("invalid_legacy_snapshot");
  }

  const materialsById = new Map();
  const rollKeys = new Set();
  for (const material of snapshot.materials) {
    if (!material || material.external) continue;
    const materialId = String(material.id ?? "");
    if (!materialId || materialId.includes("|") || materialId.includes("/") || materialsById.has(materialId)) fail("duplicate_or_missing_material_identity");
    if (!Array.isArray(material.rolls)) fail("invalid_legacy_roll_list");
    materialsById.set(materialId, material);
    for (const roll of material.rolls) {
      const rollId = String(roll?.id ?? "");
      if (!rollId || rollId.includes("|") || rollId.includes("/")) fail("missing_roll_identity");
      if (roll.warehouse !== undefined && roll.warehouse !== null &&
          !["1", "2", "3"].includes(String(roll.warehouse))) fail("invalid_legacy_warehouse");
      const key = keyOf(materialId, rollId);
      if (rollKeys.has(key)) fail("duplicate_roll_identity");
      rollKeys.add(key);
    }
  }

  const strictQuantity = value => {
    if (value === null || value === undefined || String(value).trim() === "") fail("invalid_legacy_quantity");
    const quantity = parseStockQuantity(value);
    const normalized = String(value).trim()
      .replace(/[٠-٩۰-۹]/g, digit => {
        const code = digit.charCodeAt(0);
        return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
      })
      .replace(/٫/g, ".").replace(/,/g, ".");
    if (!Number.isFinite(Number(normalized)) || !Number.isFinite(quantity)) fail("invalid_legacy_quantity");
    return quantity;
  };

  for (const material of materialsById.values()) {
    for (const roll of Array.isArray(material.rolls) ? material.rolls : []) {
      if (strictQuantity(roll.open) < 0) fail("negative_opening_roll_balance");
    }
  }

  for (const movement of snapshot.movements) {
    if (!movement) continue;
    const key = keyOf(movement.mid, movement.rid);
    if (!rollKeys.has(key)) fail("movement_references_missing_roll");
    const quantity = strictQuantity(movement.q);
    if (!["in", "out", "adj"].includes(movement.t)) fail("invalid_movement_type");
    if (movement.t === "adj" ? quantity === 0 : quantity <= 0) fail("invalid_movement_quantity");
  }
  for (const sale of snapshot.sales) {
    if (!sale || sale.void) continue;
    for (const line of Array.isArray(sale.lines) ? sale.lines : []) {
      if (!line || line.external) continue;
      const key = keyOf(line.mid, line.rid);
      if (!rollKeys.has(key)) fail("sale_references_missing_roll");
      if (strictQuantity(line.q) <= 0) fail("invalid_sale_quantity");
    }
  }

  const reconstructed = reconstructLegacyRollBalances(snapshot);
  const plan = [];
  let matchedExisting = 0;
  for (const key of [...rollKeys].sort((a, b) => a.localeCompare(b))) {
    const available = reconstructed[key];
    if (!Number.isFinite(available) || available < -0.0001) fail("negative_legacy_roll_balance");
    const existing = existingBalances[key];
    let revision = 0;
    if (existing !== undefined) {
      if (!existing || !Number.isFinite(existing.available) ||
          !Number.isSafeInteger(existing.revision) || existing.revision < 0) {
        fail("invalid_existing_roll_balance");
      }
      if (Math.abs(Math.round(existing.available * 100) / 100 - available) > 0.0001) {
        fail("existing_balance_mismatch");
      }
      revision = existing.revision;
      matchedExisting += 1;
    }
    const [materialId, rollId] = key.split("|");
    plan.push(Object.freeze({ key, materialId, rollId, available, revision }));
  }

  for (const key of Object.keys(existingBalances)) {
    if (!rollKeys.has(key)) fail("orphan_existing_roll_balance");
  }
  return Object.freeze({
    rollCount: plan.length,
    matchedExisting,
    createCount: plan.length - matchedExisting,
    balances: Object.freeze(plan)
  });
}


/**
 * Transaction precondition: call this with balance documents freshly read
 * through the SAME Firestore transaction that will perform the writes.
 * It rejects a plan computed from an older snapshot, including a competing
 * sale that has already advanced the roll revision.
 */
export function assertRollSalePlanCurrent(currentBalances, updates) {
  if (!currentBalances || typeof currentBalances !== "object" || !Array.isArray(updates) || !updates.length) {
    fail("invalid_roll_sale_plan");
  }
  for (const update of updates) {
    const current = currentBalances[update.key];
    if (!current || !Number.isSafeInteger(current.revision) ||
        current.revision !== update.expectedRevision ||
        !Number.isFinite(current.available) ||
        Math.abs(Math.round(current.available * 100) / 100 - update.previousAvailable) > 0.0001) {
      fail("stale_roll_balance_revision");
    }
  }
  return true;
}


/**
 * Plans one inventory movement against a freshly-read roll balance.
 * The caller must commit the returned balance and an immutable movement
 * record together in one Firestore transaction.
 */
export function planRollMovement(balanceDocuments, { materialId, rollId, type, quantity } = {}) {
  if (!materialId || !rollId || !["in", "out", "adj"].includes(type)) fail("invalid_roll_movement");
  const amount = Number(quantity);
  if (!Number.isFinite(amount) || (type === "adj" ? amount === 0 : amount <= 0)) fail("invalid_roll_movement_quantity");
  const key = keyOf(materialId, rollId);
  const current = balanceDocuments && balanceDocuments[key];
  if (!current || !Number.isFinite(current.available) ||
      !Number.isSafeInteger(current.revision) || current.revision < 0) {
    fail("missing_or_invalid_roll_balance");
  }
  const available = Math.round(current.available * 100) / 100;
  const delta = type === "out" ? -amount : amount;
  const nextAvailable = Math.round((available + delta) * 100) / 100;
  if (nextAvailable < -0.0001) fail("insufficient_roll_stock");
  return Object.freeze([Object.freeze({
    key, type, quantity: amount, expectedRevision: current.revision,
    nextRevision: current.revision + 1, previousAvailable: available,
    nextAvailable: Math.max(0, nextAvailable)
  })]);
}

/** Plans a two-roll warehouse transfer as one all-or-nothing transaction. */
export function planRollTransfer(balanceDocuments, { materialId, fromRollId, toRollId, quantity } = {}) {
  if (!materialId || !fromRollId || !toRollId || String(fromRollId) === String(toRollId)) fail("invalid_roll_transfer");
  const amount = Number(quantity);
  if (!Number.isFinite(amount) || amount <= 0) fail("invalid_roll_transfer_quantity");
  const sourceKey = keyOf(materialId, fromRollId);
  const targetKey = keyOf(materialId, toRollId);
  const source = balanceDocuments && balanceDocuments[sourceKey];
  const target = balanceDocuments && balanceDocuments[targetKey];
  for (const current of [source, target]) {
    if (!current || !Number.isFinite(current.available) ||
        !Number.isSafeInteger(current.revision) || current.revision < 0) {
      fail("missing_or_invalid_roll_balance");
    }
  }
  const sourceAvailable = Math.round(source.available * 100) / 100;
  const targetAvailable = Math.round(target.available * 100) / 100;
  if (amount > sourceAvailable + 0.0001) fail("insufficient_roll_stock");
  return Object.freeze([
    Object.freeze({ key: sourceKey, type: "out", quantity: amount,
      expectedRevision: source.revision, nextRevision: source.revision + 1,
      previousAvailable: sourceAvailable, nextAvailable: Math.max(0, Math.round((sourceAvailable - amount) * 100) / 100) }),
    Object.freeze({ key: targetKey, type: "in", quantity: amount,
      expectedRevision: target.revision, nextRevision: target.revision + 1,
      previousAvailable: targetAvailable, nextAvailable: Math.round((targetAvailable + amount) * 100) / 100 })
  ].sort((a, b) => a.key.localeCompare(b.key)));
}


/**
 * Read-only planner for a purchase that introduces new rolls.
 * Each line becomes one new roll balance at revision 1 and one immutable
 * inbound movement. The Firestore adapter must create all balances,
 * movements, and the purchase header in one transaction.
 */
export function planRollPurchase({ purchaseId, lines } = {}) {
  const id = String(purchaseId ?? "");
  if (!id || id.length > 120 || id.includes("/") || id.includes("|") ||
      !Array.isArray(lines) || !lines.length || lines.length > 100) {
    fail("invalid_roll_purchase");
  }
  const seen = new Set();
  const planned = lines.map((line, index) => {
    const materialId = String(line?.materialId ?? "");
    const rollId = String(line?.rollId ?? "");
    const quantity = Number(line?.quantity);
    const unitCost = Number(line?.unitCost);
    const warehouse = String(line?.warehouse ?? "");
    if (!materialId || !rollId || materialId.length > 120 || rollId.length > 120 ||
        materialId.includes("/") || rollId.includes("/") ||
        materialId.includes("|") || rollId.includes("|")) fail("invalid_purchase_roll_identity");
    const key = keyOf(materialId, rollId);
    if (seen.has(key)) fail("duplicate_purchase_roll");
    seen.add(key);
    const roundedQuantity = Math.round(quantity * 100) / 100;
    if (!Number.isFinite(quantity) || quantity <= 0 || roundedQuantity <= 0 ||
        !Number.isFinite(unitCost) || unitCost < 0 ||
        !["1", "2", "3"].includes(warehouse)) fail("invalid_roll_purchase_line");
    const movementId = "purchase_" + id + "_" +
      encodeURIComponent(materialId) + "_" + encodeURIComponent(rollId);
    return Object.freeze({
      index, key, materialId, rollId, quantity: roundedQuantity,
      unitCost: Math.round(unitCost * 10000) / 10000,
      warehouse, movementId, previousAvailable: 0,
      nextAvailable: roundedQuantity,
      revision: 1
    });
  });
  return Object.freeze({
    purchaseId: id,
    lines: Object.freeze(planned)
  });
}


/**
 * Plans the stock side of a saved-sale state change.
 * "void" returns sold quantities to their original rolls; "restore" deducts
 * them again. The caller must commit every returned update and an immutable
 * movement/action record in one Firestore transaction.
 */
export function planRollSaleStateChange(balanceDocuments, lines, action) {
  if (!balanceDocuments || typeof balanceDocuments !== "object" ||
      !Array.isArray(lines) || !lines.length || !["void", "restore"].includes(action)) {
    fail("invalid_roll_sale_state_change");
  }
  const totals = new Map();
  for (const line of lines) {
    const materialId = String(line?.materialId ?? "");
    const rollId = String(line?.rollId ?? "");
    const quantity = Number(line?.quantity);
    if (!materialId || !rollId || !Number.isFinite(quantity) || quantity <= 0) {
      fail("invalid_roll_sale_state_change_line");
    }
    const key = keyOf(materialId, rollId);
    totals.set(key, Math.round(((totals.get(key) || 0) + quantity) * 100) / 100);
  }
  const type = action === "void" ? "in" : "out";
  const updates = [];
  for (const [key, quantity] of [...totals.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const current = balanceDocuments[key];
    if (!current || !Number.isFinite(current.available) ||
        !Number.isSafeInteger(current.revision) || current.revision < 0) {
      fail("missing_or_invalid_roll_balance");
    }
    const previousAvailable = Math.round(current.available * 100) / 100;
    const nextAvailable = Math.round((previousAvailable + (type === "in" ? quantity : -quantity)) * 100) / 100;
    if (nextAvailable < -0.0001) fail("insufficient_roll_stock");
    updates.push(Object.freeze({
      key, action, type, quantity,
      expectedRevision: current.revision,
      nextRevision: current.revision + 1,
      previousAvailable,
      nextAvailable: Math.max(0, nextAvailable)
    }));
  }
  return Object.freeze(updates);
}
