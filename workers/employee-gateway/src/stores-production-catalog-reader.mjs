/**
 * Development candidate reader for the canonical manager catalog.
 * Group/material metadata lives in materialGroups/materials; physical stock
 * remains in inventory/{materialId}/rolls and is reconciled by the nested
 * inventory reader. The metadata paths are not allowed by the currently
 * deployed production rules, so this adapter is not UI-wired or production-ready.
 */
import { createProductionStoresInventoryReader } from "./stores-production-inventory-reader.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const cleanId = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const positivePrice = (value, code) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > 100000000) fail(code);
  return number;
};

function normalizeGroup(snapshot) {
  const raw = snapshot.data() || {};
  const id = cleanId(raw.groupId ?? snapshot.id, "invalid_catalog_group_id");
  if (id !== snapshot.id) fail("catalog_group_document_id_mismatch");
  const name = String(raw.name ?? "").trim();
  if (!name || name.length > 120) fail("invalid_catalog_group_name");
  if (raw.active !== true) return null;
  return Object.freeze({ id, groupId: id, name, active: true });
}

function normalizeMaterial(snapshot, groupsById) {
  const raw = snapshot.data() || {};
  const id = cleanId(raw.materialId ?? snapshot.id, "invalid_catalog_material_id");
  if (id !== snapshot.id) fail("catalog_material_document_id_mismatch");
  const groupId = cleanId(raw.groupId, "invalid_catalog_material_group");
  const group = groupsById.get(groupId);
  if (!group) fail("catalog_material_group_missing_or_inactive");
  const name = String(raw.name ?? "").trim();
  const number = raw.number == null ? "" : String(raw.number);
  if (!name || name.length > 160 || number.length > 80) fail("invalid_catalog_material_name");
  if (raw.unit !== "m" || raw.active !== true) fail("invalid_catalog_material_state");
  return Object.freeze({
    id, materialId: id, groupId, groupName: group.name, name, number,
    wholesalePrice: positivePrice(raw.wholesalePrice, "invalid_catalog_wholesale_price"),
    retailPrice: positivePrice(raw.retailPrice, "invalid_catalog_retail_price"),
    unit: "m", active: true
  });
}

export function createProductionStoresCatalogReader(api, db, session) {
  if (!session || session.role !== "manager" || session.emailVerified !== true ||
      typeof session.uid !== "string" || !session.uid.trim() ||
      typeof session.storeId !== "string" || !session.storeId.trim()) {
    fail("verified_active_store_manager_required");
  }
  if (!api || typeof api.collection !== "function" || typeof api.getDocs !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = cleanId(session.storeId, "invalid_store_id");
  const base = ["stores", storeId];
  const inventoryReader = createProductionStoresInventoryReader(api, db, session);

  async function listCatalog() {
    const [groupsSnapshot, materialsSnapshot, inventory] = await Promise.all([
      api.getDocs(api.collection(db, ...base, "materialGroups")),
      api.getDocs(api.collection(db, ...base, "materials")),
      inventoryReader.listInventory()
    ]);
    const groups = groupsSnapshot.docs.map(normalizeGroup).filter(Boolean);
    groups.sort((a, b) => a.name.localeCompare(b.name, "ar"));
    const groupsById = new Map(groups.map(group => [group.id, group]));
    const inventoryById = new Map(inventory.map(item => [item.materialId, item]));
    const materials = materialsSnapshot.docs.map(snapshot => normalizeMaterial(snapshot, groupsById));
    materials.sort((a, b) => a.name.localeCompare(b.name, "ar"));
    const rollBalances = [];
    const enrichedMaterials = materials.map(material => {
      const stock = inventoryById.get(material.materialId);
      const rolls = stock?.rolls || [];
      for (const roll of rolls) rollBalances.push(Object.freeze({
        materialId: material.materialId,
        rollId: roll.rollId,
        available: roll.available,
        warehouse: roll.warehouse
      }));
      return Object.freeze({
        ...material,
        available: stock?.available || 0,
        rollCount: rolls.length,
        rolls
      });
    });
    return Object.freeze({
      groups: Object.freeze(groups),
      materials: Object.freeze(enrichedMaterials),
      rollBalances: Object.freeze(rollBalances)
    });
  }

  return Object.freeze({ listCatalog });
}
