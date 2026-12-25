'use strict';

/*
 * Computes an append/update-only employee operational delta.
 * It never writes to Firestore. Deleted records are rejected until an
 * explicit audited void/adjustment workflow is implemented.
 */
const { validateEmployeeProjection } = require('./employee-projection-guard');

const ALLOWED = /^(sales\/[^/]+(?:\/lines\/[^/]+)?|sales\/[^/]+\/priceEdits\/[^/]+|inventory\/[^/]+(?:\/rolls\/[^/]+)?|movements\/[^/]+)$/;

function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
}
function mapDocuments(documents, label) {
  if (!Array.isArray(documents)) throw new Error('EMPLOYEE_DELTA_DOCUMENTS_REQUIRED:' + label);
  const out = new Map();
  for (const item of documents) {
    if (!item || typeof item.path !== 'string' || !item.path.startsWith('stores/') ||
        !item.data || typeof item.data !== 'object' || Array.isArray(item.data)) {
      throw new Error('EMPLOYEE_DELTA_DOCUMENT_INVALID:' + label);
    }
    const relative = item.path.slice(item.path.indexOf('/', 7) + 1);
    if (!ALLOWED.test(relative)) continue;
    validateEmployeeProjection(item.data);
    if (out.has(item.path)) throw new Error('EMPLOYEE_DELTA_DUPLICATE_PATH:' + item.path);
    out.set(item.path, item.data);
  }
  return out;
}
function validatePriceChangeAudit(previous, next, storeId) {
  const prefix = 'stores/' + storeId + '/sales/';
  for (const [path, data] of next) {
    const match = path.match(/^stores\/[^/]+\/sales\/([^/]+)\/lines\/([^/]+)$/);
    if (!match) continue;
    const old = previous.get(path);
    if (!old || Number(old.p) === Number(data.p)) continue;
    const lineMatch = match[2].match(/^line-(\d+)$/);
    if (!lineMatch) throw new Error('EMPLOYEE_PRICE_CHANGE_LINE_INDEX_UNRESOLVED:' + path);
    const lineIndex = Number(lineMatch[1]);
    const audited = [...next.entries()].some(([editPath, edit]) => {
      if (!editPath.startsWith(prefix + match[1] + '/priceEdits/')) return false;
      if (previous.has(editPath)) return false;
      return Number(edit.lineIndex) === lineIndex &&
        Number(edit.oldPrice) === Number(old.p) &&
        Number(edit.newPrice) === Number(data.p);
    });
    if (!audited) throw new Error('EMPLOYEE_PRICE_CHANGE_REQUIRES_AUDIT_ENTRY:' + path);
  }
}

function createEmployeeOperationalDelta(previousDocuments, nextDocuments, storeId) {
  if (typeof storeId !== 'string' || !storeId.trim() || storeId.includes('/')) {
    throw new Error('EMPLOYEE_DELTA_STORE_ID_REQUIRED');
  }
  const prefix = 'stores/' + storeId + '/';
  const previous = mapDocuments(previousDocuments, 'previous');
  const next = mapDocuments(nextDocuments, 'next');
  for (const path of [...previous.keys(), ...next.keys()]) {
    if (!path.startsWith(prefix)) throw new Error('EMPLOYEE_DELTA_STORE_SCOPE_MISMATCH');
  }
  validatePriceChangeAudit(previous, next, storeId);
  const writes = [];
  for (const [path, data] of next) {
    const old = previous.get(path);
    if (old === undefined || stable(old) !== stable(data)) {
      const isPriceEdit = /\/priceEdits\//.test(path);
      if (isPriceEdit && old !== undefined) {
        throw new Error('EMPLOYEE_PRICE_EDIT_HISTORY_IMMUTABLE');
      }
      writes.push(Object.freeze({
        operation: isPriceEdit ? 'create' : 'set',
        path,
        data
      }));
    }
  }
  for (const path of previous.keys()) {
    if (!next.has(path)) throw new Error('EMPLOYEE_DELETE_REQUIRES_AUDITED_VOID:' + path);
  }
  return Object.freeze({
    mode: 'employee-operational-delta',
    storeId,
    writes: Object.freeze(writes)
  });
}
module.exports = { createEmployeeOperationalDelta };
