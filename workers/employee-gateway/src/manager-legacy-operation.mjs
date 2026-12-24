import { buildLegacyStockProjection } from "./legacy-stock.mjs";
import { nextStockRevision, requireOnlineRequest } from "./online-mode.mjs";

const COLLECTIONS = new Set(["stk", "stkg", "mov", "sal", "pur"]);
const MAX_SNAPSHOT_DOCUMENTS = 500;
const OPERATION_COLLECTIONS = Object.freeze({
  "sale.create": new Set(["sal"]),
  "sale.update": new Set(["sal"]),
  "sale.void_restore": new Set(["sal"]),
  "stock.material.save": new Set(["stk"]),
  "stock.material.delete": new Set(["stk", "mov"]),
  "stock.roll.save": new Set(["stk", "mov"]),
  "stock.movement": new Set(["mov"]),
  "purchase.receive": new Set(["stkg", "stk", "mov", "pur"]),
  "customer.account": new Set(["sal"])
});
function fail(code, status = 409) { throw Object.assign(new Error(code), { code, status }); }
function safeId(value, code) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(id)) fail(code, 400);
  return id;
}
function stable(value) {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
async function fingerprint(payload) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stable(payload))));
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function unwrap(documents) {
  const result = [];
  for (const doc of documents) {
    if (!doc || !doc.data) fail("legacy_record_corrupt", 503);
    if (doc.data.del === true) continue;
    if (typeof doc.data.u !== "number" || !Number.isFinite(doc.data.u) || typeof doc.data.d !== "string") fail("legacy_record_corrupt", 503);
    let record;
    try { record = JSON.parse(doc.data.d); } catch { fail("legacy_record_corrupt", 503); }
    if (!record || typeof record !== "object" || Array.isArray(record)) fail("legacy_record_corrupt", 503);
    result.push(record);
  }
  return result;
}
function validateChanges(operationType, changes) {
  const allowed = OPERATION_COLLECTIONS[operationType];
  if (!allowed) fail("manager_operation_not_supported", 400);
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > 20) fail("invalid_manager_changes", 400);
  const seen = new Set();
  for (const change of changes) {
    if (!change || typeof change !== "object" || !COLLECTIONS.has(change.collection) || !allowed.has(change.collection)) {
      fail("manager_collection_not_allowed", 403);
    }
    const id = String(change.id || "");
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) fail("invalid_record_id", 400);
    const key = change.collection + "/" + id;
    if (seen.has(key)) fail("duplicate_manager_change", 400);
    seen.add(key);
    if (change.deleted !== true && (!change.record || typeof change.record !== "object" || Array.isArray(change.record))) {
      fail("invalid_manager_record", 400);
    }
    if (change.deleted !== true && String(change.record.id || "") !== id) fail("manager_record_id_mismatch", 400);
  }
  const collections = new Set(changes.map(change => change.collection));
  if (operationType === "purchase.receive" && (!collections.has("stkg") || !collections.has("stk") || !collections.has("mov") || !collections.has("pur"))) {
    fail("incomplete_purchase_operation", 400);
  }
  if (operationType === "sale.create" && (changes.length !== 1 || changes[0].collection !== "sal" || changes[0].deleted ||
      !Array.isArray(changes[0].record.lines) || changes[0].record.lines.length < 1)) {
    fail("invalid_sale_create_operation", 400);
  }
  if (operationType === "sale.void_restore" && (changes.length !== 1 || changes[0].collection !== "sal" || changes[0].deleted)) {
    fail("invalid_sale_void_operation", 400);
  }
  if (operationType === "sale.update" && (changes.length !== 1 || changes[0].collection !== "sal" || changes[0].deleted ||
      !Array.isArray(changes[0].record.lines))) {
    fail("invalid_sale_update_operation", 400);
  }
  if (operationType === "sale.void_restore" && typeof changes[0].record.void !== "boolean") {
    fail("invalid_sale_void_state", 400);
  }
  if (operationType === "stock.material.save" &&
      (changes.length !== 1 || changes[0].collection !== "stk" || changes[0].deleted)) {
    fail("invalid_material_save_operation", 400);
  }
  if (operationType === "stock.roll.save" &&
      (changes.filter(change => change.collection === "stk" && !change.deleted).length !== 1 ||
       changes.some(change => !["stk", "mov"].includes(change.collection)) ||
       changes.some(change => change.collection === "stk" && change.deleted))) {
    fail("invalid_roll_save_operation", 400);
  }
  if (operationType === "stock.material.save" && changes.some(change => change.collection === "stk" && change.deleted)) {
    fail("use_stock_material_delete_operation", 400);
  }
  if (operationType === "stock.material.delete" &&
      (changes.filter(change => change.collection === "stk" && change.deleted).length !== 1 ||
       changes.some(change => change.collection === "mov" && !change.deleted))) {
    fail("invalid_material_delete_operation", 400);
  }
  if (operationType === "stock.movement" && (changes.length !== 1 || changes[0].collection !== "mov" || changes[0].deleted)) {
    fail("invalid_stock_movement_operation", 400);
  }
}
function applySnapshot(collection, rows, changes) {
  const map = new Map(rows.map(record => [String(record.id), record]));
  for (const change of changes.filter(item => item.collection === collection)) {
    if (change.deleted) map.delete(String(change.id));
    else map.set(String(change.id), change.record);
  }
  return [...map.values()];
}
function quantity(value) {
  const normalized = String(value == null ? "" : value).trim()
    .replace(/[٠-٩۰-۹]/g, digit => {
      const code = digit.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    }).replace(/[٫,]/g, ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return NaN;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : NaN;
}
function validateNewReferences(changes, snapshot) {
  const materials = new Map(snapshot.stk.map(item => [String(item.id), item]));
  for (const change of changes) {
    if (change.deleted) continue;
    if (change.collection === "mov") {
      const movement = change.record;
      if (!["in", "out", "adj"].includes(movement.t)) fail("invalid_movement_type", 400);
      const item = materials.get(String(movement.mid || ""));
      const roll = item && (item.rolls || []).find(row => String(row.id) === String(movement.rid || ""));
      const q = quantity(movement.q);
      if (!item || !roll) fail("movement_inventory_reference_missing", 409);
      if (!Number.isFinite(q) || (movement.t === "adj" ? q === 0 : q <= 0)) fail("invalid_movement_quantity", 400);
    }
    if (change.collection === "sal" && Array.isArray(change.record.lines)) {
      for (const line of change.record.lines) {
        const q = quantity(line.q);
        if (!Number.isFinite(q) || q <= 0) fail("invalid_sale_quantity", 400);
        if (line.external) continue;
        const item = materials.get(String(line.mid || ""));
        const roll = item && (item.rolls || []).find(row => String(row.id) === String(line.rid || ""));
        if (!item || !roll) fail("sale_inventory_reference_missing", 409);
      }
    }
  }
}

/**
 * Owner-only atomic write path for the existing legacy collections.
 * Client submits a draft delta; this module validates its scope and resulting
 * stock projection, assigns new invoice numbers, then writes wrappers + revision
 * + idempotency receipt in one Firestore transaction.
 */
export async function applyManagerLegacyOperation({
  db, ownerUid, actorUid, operationId, operationType, expectedRevision, changes, now = Date.now()
}) {
  const owner = safeId(ownerUid, "owner_not_configured");
  const actor = safeId(actorUid, "invalid_actor");
  if (actor !== owner) fail("manager_owner_required", 403);
  const opId = safeId(operationId, "invalid_idempotency_key");
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) fail("invalid_expected_revision", 400);
  validateChanges(operationType, changes);
  const request = { operationType, expectedRevision, changes };
  const payloadHash = await fingerprint(request);

  return db.runTransaction(async tx => {
    const settingsPath = "users/" + owner + "/employeeGateway/settings";
    const settings = await tx.get(settingsPath);
    if (!settings.exists || settings.data.employeeGatewayEnabled !== true) fail("employee_gateway_disabled", 403);
    requireOnlineRequest({ requestOnline: true, ownerOnlineOnly: settings.data.onlineOnly === true });
    const revision = settings.data.stockRevision;
    if (!Number.isSafeInteger(revision) || revision < 0) fail("stock_revision_missing", 503);
    const configuredInvoiceCounter = settings.data.nextInvoiceNumber;
    if (!Number.isSafeInteger(configuredInvoiceCounter) || configuredInvoiceCounter < 1 || configuredInvoiceCounter >= Number.MAX_SAFE_INTEGER) {
      fail("invoice_counter_missing", 503);
    }

    const receiptPath = "users/" + owner + "/managerOperations/" + opId;
    const prior = await tx.get(receiptPath);
    if (prior.exists) {
      if (prior.data.actorUid !== actor || prior.data.payloadHash !== payloadHash) fail("idempotency_key_reused", 409);
      return prior.data.safeReceipt;
    }
    if (revision !== expectedRevision) fail("stock_revision_conflict", 409);

    const parent = "users/" + owner;
    const [stockDocs, movementDocs, saleDocs] = await Promise.all([
      tx.list(parent, "stk"), tx.list(parent, "mov"), tx.list(parent, "sal")
    ]);
    // Never calculate stock from a silently truncated Firestore query result.
    // The REST adapter fetches at most MAX_SNAPSHOT_DOCUMENTS + 1 as a sentinel.
    if ([stockDocs, movementDocs, saleDocs].some(rows =>
      !Array.isArray(rows) || rows.length > MAX_SNAPSHOT_DOCUMENTS
    )) fail("manager_snapshot_too_large", 503);
    const current = {
      stk: unwrap(stockDocs), mov: unwrap(movementDocs), sal: unwrap(saleDocs)
    };
    const changeRows = [];
    for (const change of changes) {
      const currentDocs = change.collection === "stk" ? stockDocs :
        change.collection === "mov" ? movementDocs :
        change.collection === "sal" ? saleDocs : null;
      const listed = currentDocs && currentDocs.find(doc => doc.id === change.id);
      let existing = listed
        ? { exists: true, data: listed.data, updateTime: listed.updateTime }
        : await tx.get(parent + "/" + change.collection + "/" + change.id);
      const record = change.deleted ? null : structuredClone(change.record);
      if (operationType === "sale.create" && change.collection === "sal" && record && Array.isArray(record.lines) && record.lines.length) {
        if (existing && existing.exists) fail("sale_record_already_exists", 409);
        const invoiceNumber = configuredInvoiceCounter;
        record.no = String(invoiceNumber);
        changeRows.push({ collection: change.collection, id: change.id, record, deleted: false, invoiceNumber, existing });
      } else {
        if ((operationType === "sale.update" || operationType === "sale.void_restore") && (!existing || !existing.exists)) {
          fail("manager_record_missing", 409);
        }
        changeRows.push({ collection: change.collection, id: change.id, record, deleted: !!change.deleted, existing });
      }
    }

    for (const change of changeRows.filter(row => row.collection === "stk")) {
      const previous = current.stk.find(item => String(item.id) === change.id);
      if (change.deleted) {
        if (current.sal.some(sale => (sale.lines || []).some(line => String(line.mid) === change.id))) {
          fail("material_has_sales_history", 409);
        }
        const movements = current.mov.filter(move => String(move.mid) === change.id);
        const removedMovements = new Set(changeRows.filter(row => row.collection === "mov" && row.deleted).map(row => row.id));
        if (movements.some(move => !removedMovements.has(String(move.id)))) fail("material_has_movement_history", 409);
      } else if (previous) {
        const remainingRolls = new Set((change.record.rolls || []).map(roll => String(roll.id)));
        const removedRolls = (previous.rolls || []).filter(roll => !remainingRolls.has(String(roll.id)));
        for (const roll of removedRolls) {
          if (current.sal.some(sale => !sale.void && (sale.lines || []).some(line =>
            String(line.mid) === change.id && String(line.rid || "") === String(roll.id)))) {
            fail("roll_has_sales_history", 409);
          }
        }
      }
    }

    const nextSnapshot = {
      stk: applySnapshot("stk", current.stk, changeRows),
      mov: applySnapshot("mov", current.mov, changeRows),
      sal: applySnapshot("sal", current.sal, changeRows)
    };
    validateNewReferences(changeRows, nextSnapshot);
    const projection = buildLegacyStockProjection(nextSnapshot);
    if (projection.diagnostics.negativeBalanceCount) fail("stock_would_become_negative", 409);

    const nextRevision = nextStockRevision(revision);
    const nextInvoiceNumber = changeRows.reduce((value, row) =>
      row.invoiceNumber ? Math.max(value, row.invoiceNumber + 1) : value,
    configuredInvoiceCounter);

    const written = [];
    for (const row of changeRows) {
      const wrapper = row.deleted
        ? { u: Number(now), del: true, d: "" }
        : { u: Number(now), del: false, d: JSON.stringify(row.record) };
      const path = parent + "/" + row.collection + "/" + row.id;
      if (row.existing && row.existing.exists) tx.replace(path, wrapper, row.existing.updateTime);
      else tx.create(path, wrapper);
      written.push({ collection: row.collection, id: row.id, wrapper });
    }
    tx.replace(settingsPath, {
      ...settings.data,
      stockRevision: nextRevision,
      nextInvoiceNumber
    }, settings.updateTime);
    const safeReceipt = {
      operationId: opId, operationType, revision: nextRevision,
      invoiceNumbers: changeRows.filter(row => row.invoiceNumber).map(row => ({ id: row.id, number: String(row.invoiceNumber) })),
      changes: written,
      status: "committed"
    };
    tx.create(receiptPath, {
      operationId: opId, actorUid: actor, payloadHash, safeReceipt, createdAt: Number(now)
    });
    return safeReceipt;
  });
}
