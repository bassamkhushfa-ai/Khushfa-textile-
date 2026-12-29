/**
 * Canonical manager-owned catalog for a fresh stores/{storeId} workspace.
 * Groups and materials are separate documents; no legacy inventory is read.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const clean = (value, max, code) => {
  const text = String(value ?? "").trim();
  if (!text || text.length > max || text.includes("/")) fail(code);
  return text;
};
export function planCatalogGroup(input = {}) {
  const groupId = clean(input.groupId, 80, "invalid_group_id");
  const name = clean(input.name, 120, "invalid_group_name");
  return Object.freeze({ groupId, name });
}
export function planCatalogMaterial(input = {}) {
  const materialId = clean(input.materialId, 80, "invalid_material_id");
  const groupId = clean(input.groupId, 80, "invalid_material_group");
  const name = clean(input.name, 160, "invalid_material_name");
  const number = String(input.number ?? "").trim();
  const wholesalePrice = Number(input.wholesalePrice);
  const retailPrice = Number(input.retailPrice);
  if (number.length > 80) fail("invalid_material_number");
  if (!Number.isFinite(wholesalePrice) || wholesalePrice <= 0 ||
      !Number.isFinite(retailPrice) || retailPrice <= 0) fail("invalid_material_prices");
  return Object.freeze({ materialId, groupId, name, number, wholesalePrice, retailPrice, unit: "m", active: true });
}
export function createStoresCatalogService(api, db, session) {
  if (!api || !db || !session || session.role !== "manager" || session.emailVerified !== true ||
      !session.uid || !session.storeId || !session.email) fail("verified_active_store_manager_required");
  for (const name of ["doc","collection","getDocs","getDoc","setDoc","serverTimestamp","runTransaction"]) {
    if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const base = ["stores", session.storeId];
  const groupsRef = api.collection(db, ...base, "materialGroups");
  const materialsRef = api.collection(db, ...base, "materials");
  const balancesRef = api.collection(db, ...base, "rollBalances");
  const metaRef = api.doc(db, ...base, "employeeCatalogMeta", "current");
  async function listCatalog() {
    const [groupsSnap, materialsSnap, balancesSnap] = await Promise.all([api.getDocs(groupsRef), api.getDocs(materialsRef), api.getDocs(balancesRef)]);
    return Object.freeze({
      groups: groupsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      materials: materialsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      rollBalances: balancesSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    });
  }
  async function createGroup(input) {
    const group = planCatalogGroup(input);
    const ref = api.doc(db, ...base, "materialGroups", group.groupId);
    const exists = await api.getDoc(ref);
    if (exists.exists()) fail("catalog_group_already_exists");
    await api.setDoc(ref, { ...group, active: true, createdAt: api.serverTimestamp(), updatedAt: api.serverTimestamp(), updatedBy: session.uid });
    return group;
  }
  async function createMaterial(input) {
    const material = planCatalogMaterial(input);
    const groupRef = api.doc(db, ...base, "materialGroups", material.groupId);
    const group = await api.getDoc(groupRef);
    if (!group.exists() || group.data().active !== true) fail("catalog_group_not_found");
    const ref = api.doc(db, ...base, "materials", material.materialId);
    const exists = await api.getDoc(ref);
    if (exists.exists()) fail("catalog_material_already_exists");
    await api.setDoc(ref, { ...material, createdAt: api.serverTimestamp(), updatedAt: api.serverTimestamp(), updatedBy: session.uid });
    return material;
  }

  async function publishEmployeeCatalog() {
    const data = await listCatalog();
    const groupsById = new Map(data.groups.filter(g => g.active === true).map(g => [g.id, g]));
    const materialsById = new Map(data.materials.filter(m => m.active === true).map(m => [m.id, m]));
    const rows = [];
    for (const balance of data.rollBalances) {
      const material = materialsById.get(balance.materialId);
      const group = material && groupsById.get(material.groupId);
      const availableQuantity = Number(balance.available);
      if (!material || !group || !Number.isFinite(availableQuantity) || availableQuantity <= 0) continue;
      const rollId = String(balance.rollId ?? "");
      const warehouseNumber = Number(balance.warehouse);
      const wholesalePrice = Number(material.wholesalePrice);
      const retailPrice = Number(material.retailPrice);
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(material.id) ||
          !/^[A-Za-z0-9_-]{1,80}$/.test(rollId) ||
          ![1, 2, 3].includes(warehouseNumber) ||
          !(wholesalePrice > 0) || !(retailPrice > 0)) fail("invalid_employee_catalog_source_row");
      const catalogId = material.id + "__" + rollId;
      rows.push({
        catalogId, materialId: material.id, materialName: String(material.name),
        groupName: String(group.name), materialNumber: String(material.number ?? ""),
        rollId, rollLabel: rollId, availableQuantity, unit: "m",
        warehouseNumber, wholesalePrice, retailPrice, active: true
      });
    }
    if (rows.length > 399) fail("employee_catalog_exceeds_atomic_publish_limit");
    return api.runTransaction(db, async transaction => {
      const metaSnap = await transaction.get(metaRef);
      const current = metaSnap.exists() ? Number(metaSnap.data().activeGeneration) : 0;
      if (!Number.isSafeInteger(current) || current < 0 || current >= Number.MAX_SAFE_INTEGER) {
        fail("invalid_employee_catalog_generation");
      }
      const generation = current + 1;
      const updatedAt = api.serverTimestamp();
      for (const row of rows) {
        const ref = api.doc(db, ...base, "employeeCatalogGenerations", String(generation), "rolls", row.catalogId);
        transaction.set(ref, { ...row, updatedAt });
      }
      transaction.set(metaRef, {
        activeGeneration: generation, activeGenerationId: String(generation),
        rowCount: rows.length, updatedAt, updatedBy: session.uid
      });
      return Object.freeze({ generation, rowCount: rows.length });
    });
  }
  return Object.freeze({ listCatalog, createGroup, createMaterial, publishEmployeeCatalog });
}
