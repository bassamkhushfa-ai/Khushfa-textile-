'use strict';

/* Rebuilds the legacy KAPP collection shape from the isolated employee-view
   snapshot. Pure adapter only: no Firebase, browser storage, or app startup. */
const { createEmployeeKappRemotePayload } = require('./employee-kapp-remote-payload');
const { assertCompleteEmployeeRuntimeCoverage } = require('./employee-kapp-runtime-compatibility');
const { validateEmployeeProjection } = require('./employee-projection-guard');

function requireArray(value, name) {
  if (!Array.isArray(value)) throw new Error('EMPLOYEE_STORE_SNAPSHOT_COLLECTION_REQUIRED:' + name);
  return value;
}

function topRows(collections, name) {
  return requireArray(collections[name], name).map((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        typeof row.id !== 'string' || !row.id.trim() ||
        !row.data || typeof row.data !== 'object' || Array.isArray(row.data) ||
        String(row.data.id) !== row.id) {
      throw new Error('EMPLOYEE_STORE_SNAPSHOT_ROW_INVALID:' + name + ':' + index);
    }
    return { ...row.data };
  });
}

function nestedIndex(collections, name) {
  const index = new Map();
  for (const [parentIndex, entry] of requireArray(collections[name], name).entries()) {
    if (!entry || typeof entry.parentId !== 'string' || !entry.parentId.trim() ||
        !Array.isArray(entry.rows) || index.has(entry.parentId)) {
      throw new Error('EMPLOYEE_STORE_SNAPSHOT_NESTED_INVALID:' + name + ':' + parentIndex);
    }
    const seen = new Set();
    const rows = entry.rows.map((row, rowIndex) => {
      if (!row || typeof row.id !== 'string' || !row.id.trim() ||
          !row.data || typeof row.data !== 'object' || Array.isArray(row.data) ||
          seen.has(row.id)) {
        throw new Error('EMPLOYEE_STORE_SNAPSHOT_NESTED_ROW_INVALID:' + name + ':' + parentIndex + ':' + rowIndex);
      }
      seen.add(row.id);
      return { ...row.data };
    });
    index.set(entry.parentId, rows);
  }
  return index;
}

function attachNested(parents, nested, name) {
  const ids = new Set(parents.map(parent => String(parent.id)));
  for (const parentId of nested.keys()) {
    if (!ids.has(parentId)) throw new Error('EMPLOYEE_STORE_SNAPSHOT_ORPHAN_NESTED:' + name + ':' + parentId);
  }
  return parents.map(parent => ({
    ...parent,
    [name]: nested.get(String(parent.id)) || []
  }));
}

function createEmployeeKappPayloadFromStoreSnapshot(snapshot) {
  if (!snapshot || snapshot.mode !== 'employee-store-snapshot' ||
      !snapshot.collections || typeof snapshot.collections !== 'object') {
    throw new Error('EMPLOYEE_STORE_SNAPSHOT_REQUIRED');
  }
  const c = snapshot.collections;
  const jobs = c.jobs;
  if (!jobs || typeof jobs !== 'object' || Array.isArray(jobs)) {
    throw new Error('EMPLOYEE_STORE_SNAPSHOT_JOBS_REQUIRED');
  }

  const sales = topRows(c, 'sales');
  const inventory = topRows(c, 'inventory');
  const fabs = topRows(c, 'fabs');

  const salesWithLines = attachNested(
    attachNested(sales, nestedIndex(c, 'lines'), 'lines'),
    nestedIndex(c, 'priceEdits'), 'priceEdits'
  );
  const inventoryWithRolls = attachNested(inventory, nestedIndex(c, 'rolls'), 'rolls');
  const fabsWithItems = attachNested(fabs, nestedIndex(c, 'fabItems'), 'items');

  const legacyShape = {
    jobs,
    fabs: fabsWithItems,
    cats: topRows(c, 'cats'),
    whs: topRows(c, 'whs'),
    whf: topRows(c, 'whf'),
    inv: topRows(c, 'inv'),
    invg: topRows(c, 'invg'),
    stk: inventoryWithRolls,
    stkg: topRows(c, 'stkg'),
    mov: topRows(c, 'movements'),
    sal: salesWithLines,
    pur: [],
    customerAccounts: topRows(c, 'customerAccounts')
  };

  assertCompleteEmployeeRuntimeCoverage(legacyShape);
  validateEmployeeProjection(legacyShape);
  const payload = createEmployeeKappRemotePayload(legacyShape);
  validateEmployeeProjection(payload);
  return payload;
}

module.exports = { createEmployeeKappPayloadFromStoreSnapshot };
