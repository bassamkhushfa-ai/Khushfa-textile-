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
  const lineChanges = new Map();
  for (const [path, data] of next) {
    const match = path.match(/^stores\/[^/]+\/sales\/([^/]+)\/lines\/([^/]+)$/);
    if (!match) continue;
    const old = previous.get(path);
    if (old && Number(old.p) !== Number(data.p)) {
      lineChanges.set(match[1] + '|' + match[2], {
        saleId: match[1],
        lineId: match[2],
        oldPrice: Number(old.p),
        newPrice: Number(data.p)
      });
    }
  }

  const editsByLine = new Map();
  for (const [path, edit] of next) {
    const match = path.match(/^stores\/[^/]+\/sales\/([^/]+)\/priceEdits\/([^/]+)$/);
    if (!match || previous.has(path)) continue;
    if (!Number.isInteger(Number(edit.lineIndex)) || Number(edit.lineIndex) < 0 ||
        !Number.isFinite(Number(edit.oldPrice)) || !Number.isFinite(Number(edit.newPrice)) ||
        Number(edit.oldPrice) === Number(edit.newPrice) ||
        !Number.isFinite(Number(edit.at))) {
      throw new Error('EMPLOYEE_PRICE_EDIT_AUDIT_INVALID:' + path);
    }
    const lineId = 'line-' + String(Number(edit.lineIndex)).padStart(6, '0');
    const linePath = prefix + match[1] + '/lines/' + lineId;
    const oldLine = previous.get(linePath);
    const currentLine = next.get(linePath);
    if (!oldLine || !currentLine) {
      throw new Error('EMPLOYEE_PRICE_EDIT_LINE_NOT_FOUND:' + path);
    }
    const key = match[1] + '|' + lineId;
    if (!editsByLine.has(key)) editsByLine.set(key, []);
    editsByLine.get(key).push({ path, edit });
  }

  for (const [key, edits] of editsByLine) {
    edits.sort((a, b) => a.path.localeCompare(b.path));
    const [saleId, lineId] = key.split('|');
    const linePath = prefix + saleId + '/lines/' + lineId;
    const oldLine = previous.get(linePath);
    const currentLine = next.get(linePath);
    let expected = Number(oldLine.p);
    for (const { path, edit } of edits) {
      if (Number(edit.oldPrice) !== expected) {
        throw new Error('EMPLOYEE_PRICE_EDIT_AUDIT_CHAIN_INVALID:' + path);
      }
      expected = Number(edit.newPrice);
    }
    if (expected !== Number(currentLine.p)) {
      throw new Error('EMPLOYEE_PRICE_EDIT_AUDIT_FINAL_PRICE_MISMATCH:' + linePath);
    }
  }

  for (const [key] of lineChanges) {
    if (!editsByLine.has(key)) {
      throw new Error('EMPLOYEE_PRICE_CHANGE_REQUIRES_AUDIT_ENTRY:' + key);
    }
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
    const relative = path.slice(prefix.length);
    if (old !== undefined && stable(old) !== stable(data)) {
      if (/^sales\/[^/]+$/.test(relative)) {
        throw new Error('EMPLOYEE_SAVED_SALE_HEADER_IMMUTABLE');
      }
      if (/^sales\/[^/]+\/lines\/[^/]+$/.test(relative)) {
        const changed = new Set([...Object.keys(old), ...Object.keys(data)]
          .filter(key => stable(old[key]) !== stable(data[key])));
        if ([...changed].some(key => key !== 'p')) {
          throw new Error('EMPLOYEE_SAVED_SALE_LINE_ONLY_PRICE_EDITABLE');
        }
      }
      if (/^movements\/[^/]+$/.test(relative)) {
        throw new Error('EMPLOYEE_MOVEMENT_HISTORY_IMMUTABLE');
      }
    }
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
