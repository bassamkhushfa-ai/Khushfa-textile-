(function (root, factory) {
  "use strict";
  var auditApi = typeof module === "object" && module.exports
    ? require("./stock-audit.cjs")
    : root.KhushfaStockAudit;
  var api = factory(auditApi && auditApi.auditStock);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.KhushfaEmployeeCatalogMapper = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (auditStock) {
"use strict";

// Pure legacy-inventory -> employee-safe catalog mapper.
// No Firebase, browser storage, or writes. The caller supplies a snapshot
// and a Date that will be serialized as a Firestore Timestamp by the publisher.
if (typeof auditStock !== "function") throw new Error("employee_catalog_stock_audit_unavailable");

function parseNumber(value) {
  const normalized = String(value == null ? "" : value).trim()
    .replace(/[٠-٩۰-۹]/g, (digit) => {
      const code = digit.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    })
    .replace(/٫/g, ".")
    .replace(/,/g, ".");
  if (!normalized || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

function fail(code, details) {
  const error = new Error(code);
  error.code = code;
  if (details) error.details = details;
  throw error;
}

function buildEmployeeCatalogProjection(snapshot, options = {}) {
  if (!snapshot || typeof snapshot !== "object" ||
      !Array.isArray(snapshot.materials) || !Array.isArray(snapshot.groups) ||
      !Array.isArray(snapshot.movements) || !Array.isArray(snapshot.sales)) {
    fail("invalid_catalog_snapshot");
  }
  const updatedAt = options.updatedAt;
  if (!(updatedAt instanceof Date) || !Number.isFinite(updatedAt.getTime())) {
    fail("valid_updated_at_required");
  }

  // Validate identities before the broader audit so malformed IDs have a
  // deterministic mapper error and can never become Firestore document paths.
  for (const material of snapshot.materials) {
    if (!material || typeof material !== "object") fail("invalid_material");
    if (material.external) continue;
    const materialId = String(material.id ?? "");
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(materialId)) {
      fail("invalid_material_identity_or_group", { materialId });
    }
    if (!Array.isArray(material.rolls)) fail("invalid_roll_list", { materialId });
    for (const roll of material.rolls) {
      const rollId = String(roll?.id ?? "");
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(rollId)) {
        fail("invalid_roll_identity", { materialId, rollId });
      }
    }
  }

  const audit = auditStock(snapshot);
  if (audit.counts.errors) fail("stock_audit_failed", audit.issues.filter((issue) => issue.severity === "error"));

  const groups = new Map();
  for (const group of snapshot.groups) {
    const id = String(group?.id ?? "");
    const name = String(group?.name ?? "").trim();
    if (!id || !name || groups.has(id)) fail("invalid_or_duplicate_group", { id });
    groups.set(id, name);
  }

  const documents = [];
  const seenCatalogIds = new Set();
  for (const material of snapshot.materials) {
    if (!material || typeof material !== "object") fail("invalid_material");
    if (material.external) continue;

    const materialId = String(material.id ?? "");
    const groupId = String(material.gid ?? "");
    const groupName = groups.get(groupId);
    const materialName = String(material.name ?? "").trim();
    const materialNumber = String(material.num ?? "");
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(materialId) || !groupName ||
        materialName.length < 1 || materialName.length > 160 ||
        groupName.length > 120 || materialNumber.length > 80) {
      fail("invalid_material_identity_or_group", { materialId, groupId });
    }
    if (!Array.isArray(material.rolls)) fail("invalid_roll_list", { materialId });

    const wholesaleRaw = parseNumber(material.ws);
    const retailRaw = parseNumber(material.rt);
    const wholesalePrice = wholesaleRaw > 0 ? wholesaleRaw : retailRaw;
    const retailPrice = retailRaw > 0 ? retailRaw : wholesaleRaw;
    if (!(wholesalePrice > 0) || !(retailPrice > 0)) {
      fail("missing_sale_price", { materialId });
    }

    for (const roll of material.rolls) {
      const rollId = String(roll?.id ?? "");
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(rollId)) {
        fail("invalid_roll_identity", { materialId, rollId });
      }
      const catalogId = materialId + "__" + rollId;
      if (seenCatalogIds.has(catalogId)) fail("duplicate_catalog_identity", { catalogId });
      seenCatalogIds.add(catalogId);

      const balanceKey = materialId + "|" + rollId;
      if (!Object.prototype.hasOwnProperty.call(audit.balances, balanceKey)) {
        fail("missing_audited_roll_balance", { balanceKey });
      }
      const warehouseRaw = roll.warehouse == null || roll.warehouse === ""
        ? material.warehouse
        : roll.warehouse;
      const warehouseNumber = Number(parseNumber(warehouseRaw));
      if (![1, 2, 3].includes(warehouseNumber)) {
        fail("invalid_warehouse", { balanceKey, warehouse: warehouseRaw });
      }

      const rollLabel = String(roll.name ?? "").trim() || "رول";
      if (rollLabel.length > 80) fail("invalid_roll_label", { balanceKey });

      documents.push(Object.freeze({
        catalogId,
        materialId,
        materialName,
        groupName,
        materialNumber,
        rollId,
        rollLabel,
        availableQuantity: audit.balances[balanceKey],
        unit: "m",
        warehouseNumber,
        wholesalePrice,
        retailPrice,
        active: true,
        updatedAt: new Date(updatedAt.getTime())
      }));
    }
  }

  return Object.freeze({
    readOnly: true,
    sourceCounts: Object.freeze({ materials: snapshot.materials.length, documents: documents.length }),
    documents: Object.freeze(documents)
  });
}

return { buildEmployeeCatalogProjection: buildEmployeeCatalogProjection };
});
