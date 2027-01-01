/**
 * Atomic publisher for the employee-safe catalog in the deployed stores schema.
 * Reads only the manager-owned generation pointer and writes a new immutable
 * generation plus its pointer. It never writes canonical inventory or finance.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const MAX_ROWS = 399;
const FIELDS = [
  "catalogId", "materialId", "materialName", "groupName", "materialNumber",
  "rollId", "rollLabel", "availableQuantity", "unit", "warehouseNumber",
  "wholesalePrice", "retailPrice", "active", "updatedAt"
];
const safeId = value => typeof value === "string" &&
  /^[A-Za-z0-9_-]{1,80}$/.test(value);

function validateProjection(projection) {
  if (!projection || projection.readOnly !== true ||
      projection.source !== "deployed-inventory-schema" ||
      !Array.isArray(projection.documents)) fail("invalid_production_employee_catalog_projection");
  if (projection.documents.length > MAX_ROWS) fail("employee_catalog_exceeds_atomic_publish_limit");
  const seen = new Set();
  for (const row of projection.documents) {
    if (!row || typeof row !== "object" ||
        Object.keys(row).some(key => !FIELDS.includes(key)) ||
        !safeId(row.materialId) || !safeId(row.rollId) ||
        row.catalogId !== row.materialId + "__" + row.rollId ||
        seen.has(row.catalogId)) fail("invalid_or_duplicate_employee_catalog_document");
    seen.add(row.catalogId);
    if (typeof row.materialName !== "string" || !row.materialName.trim() ||
        row.materialName.length > 160 ||
        typeof row.groupName !== "string" || row.groupName.length > 120 ||
        typeof row.materialNumber !== "string" || row.materialNumber.length > 80 ||
        typeof row.rollLabel !== "string" || row.rollLabel.length > 80 ||
        row.unit !== "m" || !Number.isFinite(row.availableQuantity) ||
        row.availableQuantity < 0 || ![1, 2, 3].includes(row.warehouseNumber) ||
        !Number.isFinite(row.wholesalePrice) || row.wholesalePrice <= 0 ||
        !Number.isFinite(row.retailPrice) || row.retailPrice <= 0 ||
        row.active !== true) fail("invalid_employee_catalog_document");
  }
  return projection.documents;
}

export function createProductionEmployeeCatalogPublisher(api, db, session) {
  if (!session || session.role !== "manager" || session.emailVerified !== true ||
      typeof session.uid !== "string" || !session.uid.trim() ||
      typeof session.email !== "string" || !session.email.trim() ||
      typeof session.storeId !== "string" || !safeId(session.storeId) ||
      !api || typeof api.doc !== "function" ||
      typeof api.runTransaction !== "function" ||
      typeof api.serverTimestamp !== "function" || !db) {
    fail("verified_active_store_manager_required");
  }
  const storeId = session.storeId;
  const metaRef = api.doc(db, "stores", storeId, "employeeCatalogMeta", "current");

  async function publish(projection) {
    const documents = validateProjection(projection);
    return api.runTransaction(db, async transaction => {
      const metaSnap = await transaction.get(metaRef);
      const raw = metaSnap.exists() ? metaSnap.data() : null;
      const current = raw == null ? 0 : raw.activeGeneration;
      if (!Number.isSafeInteger(current) || current < 0 ||
          current >= Number.MAX_SAFE_INTEGER) fail("invalid_employee_catalog_generation");
      const next = current + 1;
      const generation = String(next);
      for (const row of documents) {
        const ref = api.doc(db, "stores", storeId, "employeeCatalogGenerations",
          generation, "rolls", row.catalogId);
        const payload = {};
        for (const field of FIELDS) {
          if (field !== "updatedAt") payload[field] = row[field];
        }
        payload.updatedAt = api.serverTimestamp();
        transaction.set(ref, payload);
      }
      transaction.set(metaRef, {
        activeGeneration: next,
        activeGenerationId: generation,
        rowCount: documents.length,
        updatedAt: api.serverTimestamp(),
        updatedBy: session.uid
      });
      return Object.freeze({ generation: next, rowCount: documents.length });
    });
  }

  return Object.freeze({ publish });
}
