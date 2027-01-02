/**
 * Development-only transaction adapter for balance-guarded production-shaped rolls.
 *
 * A roll stores its opening quantity in open and its live quantity in available.
 * Every subsequent movement atomically updates available/revision and creates
 * one immutable movement document. Firestore transaction retries serialize
 * concurrent writes to the same roll.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 120) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();

export function createRollBalanceGuardService(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.runTransaction !== "function") fail("firestore_api_missing_required_method");
  const storeId = safeId(session.storeId, "invalid_store_id");
  const root = ["stores", storeId];
  const materialRef = materialId => api.doc(db, ...root, "inventory", materialId);
  const rollRef = (materialId, rollId) => api.doc(
    db, ...root, "inventory", materialId, "rolls", rollId
  );
  const movementRef = movementId => api.doc(db, ...root, "movements", movementId);

  async function createOpeningRoll({ materialId, rollId, name, quantity, warehouse = null } = {}) {
    const mid = safeId(materialId, "invalid_material_id");
    const rid = safeId(rollId, "invalid_roll_id");
    const rollName = String(name ?? "").trim();
    const opening = Number(quantity);
    const wh = warehouse == null || warehouse === "" ? null : String(warehouse);
    if (!rollName || rollName.length > 120) fail("invalid_roll_name");
    if (!Number.isFinite(opening) || opening <= 0 || opening > 1000000) fail("invalid_opening_quantity");
    if (wh !== null && !["1", "2", "3"].includes(wh)) fail("invalid_roll_warehouse");
    const mRef = materialRef(mid);
    const rRef = rollRef(mid, rid);
    return api.runTransaction(db, async transaction => {
      const [materialSnap, rollSnap] = await Promise.all([
        transaction.get(mRef), transaction.get(rRef)
      ]);
      if (!materialSnap.exists()) fail("roll_material_not_found");
      if (rollSnap.exists()) fail("roll_already_exists");
      transaction.set(rRef, {
        id: rid, name: rollName, open: round2(opening), warehouse: wh,
        available: round2(opening), revision: 1, lastMovementId: ""
      });
      return Object.freeze({
        materialId: mid, rollId: rid, open: round2(opening),
        available: round2(opening), revision: 1
      });
    });
  }

  async function applyMovement({ materialId, rollId, type, quantity, date } = {}) {
    const mid = safeId(materialId, "invalid_material_id");
    const rid = safeId(rollId, "invalid_roll_id");
    if (!["in", "out", "adj"].includes(type)) fail("invalid_movement_type");
    const q = Number(quantity);
    if (!Number.isFinite(q) || q === 0 || Math.abs(q) > 1000000 ||
        (type !== "adj" && q < 0)) fail("invalid_movement_quantity");
    const timestamp = Number(date?.timestamp);
    const day = String(date?.day ?? "").trim();
    if (!Number.isFinite(timestamp) || timestamp <= 0 || !day || day.length > 20) {
      fail("invalid_movement_date");
    }
    const mRef = materialRef(mid);
    const rRef = rollRef(mid, rid);
    return api.runTransaction(db, async transaction => {
      const [materialSnap, rollSnap] = await Promise.all([
        transaction.get(mRef), transaction.get(rRef)
      ]);
      if (!materialSnap.exists()) fail("roll_material_not_found");
      if (!rollSnap.exists()) fail("roll_not_found");
      const roll = rollSnap.data();
      if (roll.id !== rid || !Number.isFinite(Number(roll.open)) ||
          !Number.isFinite(Number(roll.available)) || roll.available < 0 ||
          !Number.isSafeInteger(roll.revision) || roll.revision < 1) {
        fail("roll_balance_state_invalid");
      }
      const delta = type === "out" ? -q : q;
      const nextAvailable = round2(Number(roll.available) + delta);
      if (nextAvailable < 0) fail("insufficient_roll_stock");
      const revision = roll.revision + 1;
      const movementId = safeId(rid + "__r" + revision, "invalid_movement_id");
      const mRefForMovement = movementRef(movementId);
      const movementSnap = await transaction.get(mRefForMovement);
      if (movementSnap.exists()) fail("roll_movement_id_conflict");
      transaction.update(rRef, {
        available: nextAvailable, revision, lastMovementId: movementId
      });
      transaction.set(mRefForMovement, {
        id: movementId, mid, rid, t: type, q,
        ts: timestamp, d: day
      });
      return Object.freeze({
        materialId: mid, rollId: rid, movementId, type, quantity: q,
        previousAvailable: Number(roll.available), available: nextAvailable,
        revision
      });
    });
  }

  return Object.freeze({ createOpeningRoll, applyMovement });
}
