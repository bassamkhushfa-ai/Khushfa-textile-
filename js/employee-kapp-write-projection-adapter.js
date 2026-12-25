'use strict';

/*
 * Converts the employee-safe KAPP snapshot into the same deterministic
 * operational document layout used by manager publication. Finance and
 * customer-account documents are excluded from employee writes.
 */
const { buildEmployeeStoreDocuments } = require('./employee-store-document-adapter');

function createEmployeeKappWriteProjection(snapshot, storeId) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('EMPLOYEE_KAPP_WRITE_SNAPSHOT_REQUIRED');
  }
  const collections = {
    jobs: {},
    fabs: [],
    cats: [],
    whf: [],
    whs: [],
    invg: [],
    inv: [],
    stkg: [],
    sal: Array.isArray(snapshot.sal) ? snapshot.sal : [],
    stk: Array.isArray(snapshot.stk) ? snapshot.stk : [],
    mov: Array.isArray(snapshot.mov) ? snapshot.mov : [],
    customerAccounts: []
  };
  const built = buildEmployeeStoreDocuments({ employee: { collections } }, storeId);
  const documents = built.documents.filter(item =>
    /^(stores\/[^/]+\/(sales|inventory|movements)\/)/.test(item.path)
  );
  return Object.freeze({
    mode: 'employee-store-document-projection',
    storeId: built.storeId,
    readOnly: true,
    writesPerformed: 0,
    documents: Object.freeze(documents)
  });
}

module.exports = { createEmployeeKappWriteProjection };
