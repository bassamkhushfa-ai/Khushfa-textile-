/**
 * Manager-only writer for the canonical group/material registry.
 * Groups and material metadata are immutable after creation; changes require
 * a separately audited workflow. This adapter does not create stock balances.
 */
import { planCatalogGroup, planCatalogMaterial } from "./stores-catalog.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code, max = 80) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > max || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};

export function createProductionStoresCatalog(api, db, session) {
  if (!session || session.role !== "manager" || session.emailVerified !== true ||
      typeof session.uid !== "string" || !session.uid.trim() ||
      typeof session.storeId !== "string" || !session.storeId.trim()) {
    fail("verified_active_store_manager_required");
  }
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.runTransaction !== "function" ||
      typeof api.serverTimestamp !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = safeId(session.storeId, "invalid_store_id", 120);
  const root = ["stores", storeId];
  const groupRef = id => api.doc(db, ...root, "materialGroups", id);
  const materialRef = id => api.doc(db, ...root, "materials", id);

  async function createGroup(input = {}) {
    const group = planCatalogGroup(input);
    safeId(group.groupId, "invalid_group_id");
    return api.runTransaction(db, async transaction => {
      const ref = groupRef(group.groupId);
      const existing = await transaction.get(ref);
      if (existing.exists()) fail("catalog_group_already_exists");
      const stamp = api.serverTimestamp();
      transaction.set(ref, {
        groupId: group.groupId,
        name: group.name,
        active: true,
        createdAt: stamp,
        updatedAt: stamp,
        updatedBy: session.uid
      });
      return Object.freeze({ ...group, active: true });
    });
  }

  async function createMaterial(input = {}) {
    const material = planCatalogMaterial(input);
    safeId(material.materialId, "invalid_material_id");
    safeId(material.groupId, "invalid_material_group");
    return api.runTransaction(db, async transaction => {
      const gRef = groupRef(material.groupId);
      const mRef = materialRef(material.materialId);
      const [groupSnap, materialSnap] = await Promise.all([
        transaction.get(gRef), transaction.get(mRef)
      ]);
      if (!groupSnap.exists() || groupSnap.data().active !== true) {
        fail("catalog_group_not_found_or_inactive");
      }
      if (materialSnap.exists()) fail("catalog_material_already_exists");
      const stamp = api.serverTimestamp();
      transaction.set(mRef, {
        materialId: material.materialId,
        groupId: material.groupId,
        name: material.name,
        number: material.number,
        wholesalePrice: material.wholesalePrice,
        retailPrice: material.retailPrice,
        unit: "m",
        active: true,
        createdAt: stamp,
        updatedAt: stamp,
        updatedBy: session.uid
      });
      return Object.freeze({ ...material });
    });
  }

  return Object.freeze({ createGroup, createMaterial });
}
