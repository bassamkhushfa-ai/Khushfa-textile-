'use strict';

/* Pure manager-side publication plan; no Firebase writes or runtime integration. */
const { buildEmployeeStoreDocuments } = require('./employee-store-document-adapter');
const { validateEmployeeProjection } = require('./employee-projection-guard');

function mapEmployeeViewPath(sourcePath) {
  let m;
  if ((m = sourcePath.match(/^stores\/[^/]+\/(cats|whf|whs|invg|inv|stkg|fabs)\/([^/]+)$/))) return m[1] + '/items/' + m[2];
  if ((m = sourcePath.match(/^stores\/[^/]+\/jobs\/([^/]+)$/))) return 'jobs/items/' + m[1];
  if ((m = sourcePath.match(/^stores\/[^/]+\/sales\/([^/]+)$/))) return 'sales/items/' + m[1];
  if ((m = sourcePath.match(/^stores\/[^/]+\/sales\/([^/]+)\/lines\/([^/]+)$/))) return 'sales/items/' + m[1] + '/lines/' + m[2];
  if ((m = sourcePath.match(/^stores\/[^/]+\/sales\/([^/]+)\/priceEdits\/([^/]+)$/))) return 'sales/items/' + m[1] + '/priceEdits/' + m[2];
  if ((m = sourcePath.match(/^stores\/[^/]+\/inventory\/([^/]+)$/))) return 'inventory/items/' + m[1];
  if ((m = sourcePath.match(/^stores\/[^/]+\/inventory\/([^/]+)\/rolls\/([^/]+)$/))) return 'inventory/items/' + m[1] + '/rolls/' + m[2];
  if ((m = sourcePath.match(/^stores\/[^/]+\/movements\/([^/]+)$/))) return 'movements/items/' + m[1];
  if ((m = sourcePath.match(/^stores\/[^/]+\/customerAccounts\/([^/]+)$/))) return 'customerAccounts/items/' + m[1];
  throw new Error('EMPLOYEE_VIEW_SOURCE_PATH_NOT_APPROVED');
}

function createEmployeeViewPublicationPlan(adaptedSnapshot, storeId) {
  const built = buildEmployeeStoreDocuments(adaptedSnapshot, storeId);
  const prefix = 'stores/' + built.storeId + '/employeeViews/';
  const seen = new Set();
  const publications = built.documents.map(document => {
    const relative = mapEmployeeViewPath(document.path);
    const path = prefix + relative;
    if (seen.has(path)) throw new Error('DUPLICATE_EMPLOYEE_VIEW_PATH');
    seen.add(path);
    validateEmployeeProjection(document.data);
    return Object.freeze({
      operation: relative.includes('/priceEdits/') ? 'create' : 'set',
      path,
      data: Object.freeze({ ...document.data })
    });
  });
  return Object.freeze({
    mode: 'employee-view-publication-plan',
    storeId: built.storeId,
    executed: false,
    writeCount: publications.length,
    publications: Object.freeze(publications)
  });
}

module.exports = { mapEmployeeViewPath, createEmployeeViewPublicationPlan };
