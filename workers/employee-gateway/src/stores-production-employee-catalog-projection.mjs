/**
 * Pure adapter from the deployed stores inventory catalog reader to the
 * employee-safe catalog publisher contract. It does not read or write Firebase.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value);
const numberOrNull = value => {
  if (value == null || value === "") return null;
  const normalized = String(value).trim()
    .replace(/[٠-٩۰-۹]/g, digit => {
      const code = digit.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    })
    .replace(/٫/g, ".").replace(/,/g, ".");
  if (!/^[+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
};

export function buildProductionEmployeeCatalogProjection(catalog, options = {}) {
  if (!catalog || catalog.source !== "deployed-inventory-schema" ||
      !Array.isArray(catalog.materials)) fail("invalid_production_catalog");
  const updatedAt = options.updatedAt;
  if (!(updatedAt instanceof Date) || !Number.isFinite(updatedAt.getTime())) {
    fail("valid_updated_at_required");
  }

  const documents = [];
  const seen = new Set();
  for (const material of catalog.materials) {
    if (!material || typeof material !== "object") fail("invalid_production_material");
    if (material.external === true) continue;

    const materialId = material.materialId;
    const groupName = String(material.groupName ?? "").trim();
    const materialName = String(material.name ?? "").trim();
    const materialNumber = String(material.number ?? "");
    if (!safeId(materialId) || !groupName || groupName.length > 120 ||
        !materialName || materialName.length > 160 || materialNumber.length > 80) {
      fail("invalid_production_material_identity");
    }

    const wholesaleRaw = numberOrNull(material.wholesalePrice);
    const retailRaw = numberOrNull(material.retailPrice);
    const wholesalePrice = wholesaleRaw > 0 ? wholesaleRaw : retailRaw;
    const retailPrice = retailRaw > 0 ? retailRaw : wholesaleRaw;
    if (!(wholesalePrice > 0) || !(retailPrice > 0)) {
      fail("production_catalog_missing_sale_price");
    }
    if (!Array.isArray(material.rolls)) fail("invalid_production_roll_list");

    for (const roll of material.rolls) {
      if (!roll || !safeId(roll.rollId)) fail("invalid_production_roll_identity");
      const catalogId = materialId + "__" + roll.rollId;
      if (seen.has(catalogId)) fail("duplicate_production_catalog_identity");
      seen.add(catalogId);

      const warehouseNumber = Number(roll.warehouse);
      if (![1, 2, 3].includes(warehouseNumber)) fail("production_catalog_invalid_warehouse");
      const availableQuantity = Number(roll.available);
      if (!Number.isFinite(availableQuantity) || availableQuantity < 0) {
        fail("production_catalog_invalid_available_quantity");
      }
      const rollLabel = String(roll.name ?? "").trim() || "رول";
      if (rollLabel.length > 80) fail("invalid_production_roll_label");

      documents.push(Object.freeze({
        catalogId, materialId, materialName, groupName, materialNumber,
        rollId: roll.rollId, rollLabel, availableQuantity, unit: "m",
        warehouseNumber, wholesalePrice, retailPrice, active: true,
        updatedAt: new Date(updatedAt.getTime())
      }));
    }
  }

  if (documents.length > 399) fail("employee_catalog_exceeds_atomic_publish_limit");
  return Object.freeze({
    readOnly: true,
    source: "deployed-inventory-schema",
    documents: Object.freeze(documents)
  });
}
