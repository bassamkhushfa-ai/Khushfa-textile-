/**
 * Read-only adapter for the guarded stores inventory layout.
 * It reads inventory/{materialId} and its nested rolls; it never reads
 * legacy users/* collections or writes catalog/stock data.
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

function normalizeRoll(snapshot, materialId) {
  const raw = snapshot.data() || {};
  const rollId = idOf(raw.id ?? snapshot.id, "invalid_store_roll_id");
  if (rollId !== snapshot.id) fail("store_roll_document_id_mismatch");
  const name = String(raw.name ?? "").trim();
  if (!name) fail("invalid_store_roll_name");
  const available = finite(raw.available, "invalid_store_roll_available");
  const opening = finite(raw.open, "invalid_store_roll_opening");
  const revision = finite(raw.revision, "invalid_store_roll_revision", { min: 1 });
  if (!Number.isInteger(revision)) fail("invalid_store_roll_revision");
  const warehouse = raw.warehouse == null ? "" : String(raw.warehouse);
  if (warehouse && !["1", "2", "3"].includes(warehouse)) fail("invalid_store_roll_warehouse");
  return Object.freeze({
    id: rollId, rollId, materialId, name, openingQuantity: opening,
    available, revision, warehouse, lastMovementId: String(raw.lastMovementId ?? "")
  });
}

function normalizeMaterial(snapshot) {
  const raw = snapshot.data() || {};
  const materialId = idOf(raw.id ?? snapshot.id, "invalid_store_material_id");
  if (materialId !== snapshot.id) fail("store_material_document_id_mismatch");
  const name = String(raw.name ?? "").trim();
  if (!name) fail("invalid_store_material_name");
  return Object.freeze({
    id: materialId, materialId, groupId: raw.gid == null ? "" : String(raw.gid),
    name, number: raw.num == null ? "" : String(raw.num),
    external: raw.external === true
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
    const materialsSnapshot = await api.getDocs(api.collection(db, ...base, "inventory"));
    const materials = materialsSnapshot.docs.map(normalizeMaterial);
    const rows = await Promise.all(materials.map(async material => {
      const rollsSnapshot = await api.getDocs(api.collection(
        db, ...base, "inventory", material.materialId, "rolls"
      ));
      const rolls = rollsSnapshot.docs.map(snapshot => normalizeRoll(snapshot, material.materialId));
      rolls.sort((a, b) => a.rollId.localeCompare(b.rollId, undefined, { numeric: true }));
      const available = round(rolls.reduce((sum, roll) => sum + roll.available, 0));
      return Object.freeze({ ...material, rolls: Object.freeze(rolls), rollCount: rolls.length, available });
    }));
    rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return Object.freeze(rows);
  }

  return Object.freeze({ listInventory });
}
