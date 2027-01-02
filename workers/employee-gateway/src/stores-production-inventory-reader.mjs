/**
 * Read-only adapter for stores/{storeId}/inventory.
 * Supports both deployed opening+movement balances and the guarded candidate
 * (available/revision). It never reads legacy users/* collections or writes.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const idOf = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const finite = (value, code, { min = 0 } = {}) => {
  if (value == null || (typeof value === "string" && !value.trim())) fail(code);
  const number = Number(value);
  if (!Number.isFinite(number) || number < min) fail(code);
  return number;
};
const round = value => Math.round((value + Number.EPSILON) * 100) / 100;

function normalizeMaterial(snapshot) {
  const raw = snapshot.data() || {};
  const materialId = idOf(raw.id ?? snapshot.id, "invalid_store_material_id");
  if (materialId !== snapshot.id) fail("store_material_document_id_mismatch");
  const name = String(raw.name ?? "").trim();
  if (!name) fail("invalid_store_material_name");
  return Object.freeze({
    id: materialId, materialId, groupId: raw.gid == null ? "" : String(raw.gid),
    name, number: raw.num == null ? "" : String(raw.num),
    // Production inventory schema stores the configured wholesale/retail
    // prices in ws/rt; keep the original scalar values for the catalog mapper.
    ws: raw.ws == null ? null : raw.ws,
    rt: raw.rt == null ? null : raw.rt,
    external: raw.external === true
  });
}

function normalizeMovement(snapshot) {
  const raw = snapshot.data() || {};
  const id = idOf(raw.id ?? snapshot.id, "invalid_store_movement_id");
  if (id !== snapshot.id) fail("store_movement_document_id_mismatch");
  const materialId = idOf(raw.mid, "invalid_store_movement_material");
  const rollId = idOf(raw.rid, "invalid_store_movement_roll");
  const type = String(raw.t ?? "");
  if (!["in", "out", "adj"].includes(type)) fail("invalid_store_movement_type");
  const quantity = type === "adj" ? Number(raw.q) : finite(raw.q, "invalid_store_movement_quantity");
  if (!Number.isFinite(quantity) || quantity === 0 || (type !== "adj" && quantity <= 0)) {
    fail("invalid_store_movement_quantity");
  }
  return { id, materialId, rollId, type, quantity };
}

function normalizeRoll(snapshot, materialId, movementsByRoll) {
  const raw = snapshot.data() || {};
  const rollId = idOf(raw.id ?? snapshot.id, "invalid_store_roll_id");
  if (rollId !== snapshot.id) fail("store_roll_document_id_mismatch");
  const name = String(raw.name ?? "").trim();
  if (!name) fail("invalid_store_roll_name");
  const opening = finite(raw.open, "invalid_store_roll_opening");
  const key = materialId + "/" + rollId;
  const movements = movementsByRoll.get(key) || [];
  const movementBalance = round(opening + movements.reduce((sum, movement) => {
    return sum + (movement.type === "in" ? movement.quantity
      : movement.type === "out" ? -movement.quantity : movement.quantity);
  }, 0));
  if (movementBalance < 0) fail("store_roll_movement_history_oversold");
  const guardFields = ["available", "revision", "lastMovementId"];
  const presentGuardFields = guardFields.filter(field =>
    Object.prototype.hasOwnProperty.call(raw, field)
  );
  const guarded = presentGuardFields.length > 0;
  if (guarded && presentGuardFields.length !== guardFields.length) {
    fail("store_roll_guard_incomplete");
  }
  const available = guarded
    ? finite(raw.available, "invalid_store_roll_available")
    : movementBalance;
  if (guarded && Math.abs(available - movementBalance) > 0.01) {
    fail("store_roll_balance_history_mismatch");
  }
  let revision = null;
  let lastMovementId = "";
  if (guarded) {
    revision = finite(raw.revision, "invalid_store_roll_revision", { min: 1 });
    if (!Number.isSafeInteger(revision)) fail("invalid_store_roll_revision");
    if (typeof raw.lastMovementId !== "string") fail("invalid_store_roll_last_movement_id");
    lastMovementId = raw.lastMovementId;
    if (lastMovementId && !movements.some(movement => movement.id === lastMovementId)) {
      fail("store_roll_last_movement_not_in_history");
    }
    if (!lastMovementId && movements.length) {
      fail("store_roll_last_movement_missing");
    }
  }
  const warehouse = raw.warehouse == null ? "" : String(raw.warehouse);
  if (warehouse && !["1", "2", "3"].includes(warehouse)) fail("invalid_store_roll_warehouse");
  return Object.freeze({
    id: rollId, rollId, materialId, name, openingQuantity: opening,
    available, revision, warehouse,
    lastMovementId,
    balanceSource: guarded ? "guarded-and-ledger-verified" : "opening-plus-movements"
  });
}

export function createProductionStoresInventoryReader(api, db, session) {
  if (!session || session.role !== "manager" || session.emailVerified !== true ||
      typeof session.uid !== "string" || !session.uid.trim() ||
      typeof session.storeId !== "string" || !session.storeId.trim()) {
    fail("verified_active_store_manager_required");
  }
  if (!api || typeof api.collection !== "function" || typeof api.getDocs !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = idOf(session.storeId, "invalid_store_id");
  const base = ["stores", storeId];

  async function listInventory() {
    const [materialsSnapshot, movementsSnapshot] = await Promise.all([
      api.getDocs(api.collection(db, ...base, "inventory")),
      api.getDocs(api.collection(db, ...base, "movements"))
    ]);
    const materials = materialsSnapshot.docs.map(normalizeMaterial);
    const movementsByRoll = new Map();
    for (const snapshot of movementsSnapshot.docs) {
      const movement = normalizeMovement(snapshot);
      const key = movement.materialId + "/" + movement.rollId;
      if (!movementsByRoll.has(key)) movementsByRoll.set(key, []);
      movementsByRoll.get(key).push(movement);
    }
    const rows = await Promise.all(materials.map(async material => {
      const rollsSnapshot = await api.getDocs(api.collection(
        db, ...base, "inventory", material.materialId, "rolls"
      ));
      const rolls = rollsSnapshot.docs.map(snapshot =>
        normalizeRoll(snapshot, material.materialId, movementsByRoll)
      );
      rolls.sort((a, b) => a.rollId.localeCompare(b.rollId, undefined, { numeric: true }));
      const available = round(rolls.reduce((sum, roll) => sum + roll.available, 0));
      return Object.freeze({ ...material, rolls: Object.freeze(rolls), rollCount: rolls.length, available });
    }));
    rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return Object.freeze(rows);
  }

  return Object.freeze({ listInventory });
}
