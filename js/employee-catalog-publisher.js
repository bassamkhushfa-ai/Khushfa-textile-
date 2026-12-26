(function (root) {
  "use strict";

  var MAX_TRANSACTION_WRITES = 400;
  var FIELDS = [
    "catalogId", "materialId", "materialName", "groupName", "materialNumber",
    "rollId", "rollLabel", "availableQuantity", "unit", "warehouseNumber",
    "wholesalePrice", "retailPrice", "active", "updatedAt"
  ];

  function fail(code) {
    var error = new Error(code);
    error.code = code;
    throw error;
  }

  function validateProjection(projection) {
    if (!projection || projection.readOnly !== true || !Array.isArray(projection.documents)) {
      fail("invalid_employee_catalog_projection");
    }
    if (projection.documents.length + 1 > MAX_TRANSACTION_WRITES) {
      fail("employee_catalog_exceeds_atomic_publish_limit");
    }
    var seen = new Set();
    projection.documents.forEach(function (row) {
      if (!row || typeof row.catalogId !== "string" ||
          !/^[A-Za-z0-9_-]{1,80}__[A-Za-z0-9_-]{1,80}$/.test(row.catalogId) ||
          seen.has(row.catalogId)) fail("invalid_or_duplicate_catalog_document");
      seen.add(row.catalogId);
      Object.keys(row).forEach(function (key) {
        if (!FIELDS.includes(key)) fail("forbidden_employee_catalog_field");
      });
      if (row.active !== true || row.unit !== "m" ||
          !Number.isFinite(row.availableQuantity) || row.availableQuantity < 0 ||
          ![1, 2, 3].includes(row.warehouseNumber) ||
          !Number.isFinite(row.wholesalePrice) || row.wholesalePrice <= 0 ||
          !Number.isFinite(row.retailPrice) || row.retailPrice <= 0) {
        fail("invalid_employee_catalog_document");
      }
    });
    return projection.documents;
  }

  async function publishEmployeeCatalog(options) {
    var context = options && options.context;
    var projection = options && options.projection;
    var session = context && context.session;
    var api = context && context.firestoreApi;
    var db = context && context.db;
    if (!session || session.role !== "owner" || session.uid !== session.workspaceId ||
        context.session !== session || !api || !db ||
        typeof api.runTransaction !== "function") fail("verified_owner_session_required");

    var documents = validateProjection(projection);
    var workspaceId = session.workspaceId;
    var metaRef = api.doc(db, "workspaces", workspaceId, "employeeCatalogMeta", "current");

    return api.runTransaction(db, async function (transaction) {
      var metaSnap = await transaction.get(metaRef);
      var current = metaSnap.exists() ? metaSnap.data().activeGeneration : 0;
      if (!Number.isSafeInteger(current) || current < 0 || current >= Number.MAX_SAFE_INTEGER) {
        fail("invalid_employee_catalog_generation");
      }
      var next = current + 1;
      // Every row and the active pointer are committed in one transaction.
      // Employees can only read the generation named by the pointer.
      documents.forEach(function (row) {
        var ref = api.doc(db, "workspaces", workspaceId,
          "employeeCatalogGenerations", String(next), "rolls", row.catalogId);
        var payload = {};
        FIELDS.forEach(function (field) { payload[field] = row[field]; });
        transaction.set(ref, payload);
      });
      transaction.set(metaRef, {
        activeGeneration: next,
        activeGenerationId: String(next),
        rowCount: documents.length,
        updatedAt: api.serverTimestamp(),
        updatedBy: session.uid
      });
      return Object.freeze({ generation: next, rowCount: documents.length });
    });
  }

  root.KHUSHFA_EMPLOYEE_CATALOG_PUBLISHER = Object.freeze({
    publish: publishEmployeeCatalog,
    maxTransactionWrites: MAX_TRANSACTION_WRITES
  });
})(window);
