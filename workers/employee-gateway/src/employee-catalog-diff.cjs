"use strict";

// Deterministic, read-only planner for reconciling a desired employee catalog
// projection against a previously read Firestore catalog snapshot.
// It never performs writes and intentionally deactivates stale rows instead
// of deleting them, preserving auditability and allowing safe reactivation.

const FIELDS = Object.freeze([
  "catalogId", "materialId", "materialName", "groupName", "materialNumber",
  "rollId", "rollLabel", "availableQuantity", "unit", "warehouseNumber",
  "wholesalePrice", "retailPrice", "active"
]);

function fail(code, details) {
  const error = new Error(code);
  error.code = code;
  if (details) error.details = details;
  throw error;
}

function validId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}__[A-Za-z0-9_-]{1,80}$/.test(value);
}

function comparable(row) {
  const out = {};
  for (const field of FIELDS) out[field] = row[field];
  return out;
}

function same(a, b) {
  return FIELDS.every((field) => a[field] === b[field]);
}

function planEmployeeCatalogDiff(desiredProjection, existingDocuments, options = {}) {
  if (!desiredProjection || desiredProjection.readOnly !== true ||
      !Array.isArray(desiredProjection.documents) || !Array.isArray(existingDocuments)) {
    fail("invalid_catalog_diff_input");
  }
  const updatedAt = options.updatedAt;
  if (!(updatedAt instanceof Date) || !Number.isFinite(updatedAt.getTime())) {
    fail("valid_updated_at_required");
  }

  const desired = new Map();
  for (const row of desiredProjection.documents) {
    if (!row || !validId(row.catalogId) || desired.has(row.catalogId)) {
      fail("invalid_or_duplicate_desired_catalog_id", { catalogId: row?.catalogId });
    }
    if (row.active !== true || row.unit !== "m" ||
        !Number.isFinite(row.availableQuantity) || row.availableQuantity < 0 ||
        ![1, 2, 3].includes(row.warehouseNumber) ||
        !Number.isFinite(row.wholesalePrice) || row.wholesalePrice <= 0 ||
        !Number.isFinite(row.retailPrice) || row.retailPrice <= 0) {
      fail("invalid_desired_catalog_document", { catalogId: row.catalogId });
    }
    desired.set(row.catalogId, row);
  }

  const existing = new Map();
  for (const row of existingDocuments) {
    if (!row || !validId(row.catalogId) || existing.has(row.catalogId)) {
      fail("invalid_or_duplicate_existing_catalog_id", { catalogId: row?.catalogId });
    }
    existing.set(row.catalogId, row);
  }

  const operations = [];
  for (const [catalogId, next] of desired) {
    const previous = existing.get(catalogId);
    if (!previous) {
      operations.push(Object.freeze({ type: "create", catalogId, document: next }));
      continue;
    }
    if (same(comparable(previous), comparable(next))) {
      operations.push(Object.freeze({ type: "unchanged", catalogId }));
      continue;
    }
    operations.push(Object.freeze({
      type: "update",
      catalogId,
      document: Object.freeze({ ...next, updatedAt: new Date(updatedAt.getTime()) })
    }));
  }

  for (const [catalogId, previous] of existing) {
    if (!desired.has(catalogId) && previous.active !== false) {
      operations.push(Object.freeze({
        type: "deactivate",
        catalogId,
        document: Object.freeze({
          ...comparable(previous),
          active: false,
          updatedAt: new Date(updatedAt.getTime())
        })
      }));
    }
  }

  const counts = { create: 0, update: 0, deactivate: 0, unchanged: 0 };
  for (const operation of operations) counts[operation.type] += 1;
  return Object.freeze({
    readOnly: true,
    operations: Object.freeze(operations),
    counts: Object.freeze(counts)
  });
}

module.exports = { planEmployeeCatalogDiff };
