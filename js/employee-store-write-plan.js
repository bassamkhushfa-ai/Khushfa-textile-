'use strict';

/*
 * Produces a validated, non-executing write plan for employee projections.
 * It does not import Firebase or perform network/storage operations.
 * Firestore Rules remain the actual authorization boundary.
 */

const { createStoreSyncContract } = require('./store-sync-contract');
const { validateEmployeeProjection } = require('./employee-projection-guard');

const OPERATIONAL_DOCUMENT = /^(sales\/[^/]+|sales\/[^/]+\/lines\/[^/]+|inventory\/[^/]+|inventory\/[^/]+\/rolls\/[^/]+|movements\/[^/]+)$/;
const PRICE_EDIT_DOCUMENT = /^sales\/[^/]+\/priceEdits\/[^/]+$/;

function createEmployeeStoreWritePlan(session, projectionResult) {
  const contract = createStoreSyncContract(session);
  if (contract.session.role !== 'employee') {
    throw new Error('EMPLOYEE_WRITE_PLAN_ROLE_REQUIRED');
  }
  if (!projectionResult || projectionResult.mode !== 'employee-store-document-projection' ||
      projectionResult.readOnly !== true || projectionResult.writesPerformed !== 0 ||
      !Array.isArray(projectionResult.documents)) {
    throw new Error('EMPLOYEE_DOCUMENT_PROJECTION_INVALID');
  }
  if (projectionResult.storeId !== contract.session.storeId) {
    throw new Error('EMPLOYEE_STORE_SCOPE_MISMATCH');
  }

  const prefix = 'stores/' + contract.session.storeId + '/';
  const seen = new Set();
  const writes = [];

  for (const document of projectionResult.documents) {
    if (!document || typeof document.path !== 'string' ||
        !document.path.startsWith(prefix) ||
        !document.data || typeof document.data !== 'object' ||
        Array.isArray(document.data)) {
      throw new Error('EMPLOYEE_DOCUMENT_INVALID');
    }
    const relativePath = document.path.slice(prefix.length);
    if (seen.has(relativePath)) throw new Error('DUPLICATE_EMPLOYEE_WRITE_PATH');
    seen.add(relativePath);

    validateEmployeeProjection(document.data);

    if (OPERATIONAL_DOCUMENT.test(relativePath)) {
      writes.push(Object.freeze({
        operation: 'set',
        path: document.path,
        data: document.data
      }));
      continue;
    }

    if (PRICE_EDIT_DOCUMENT.test(relativePath)) {
      writes.push(Object.freeze({
        operation: 'create',
        path: document.path,
        data: document.data
      }));
      continue;
    }

    if (/^customerAccounts\/[^/]+$/.test(relativePath)) {
      throw new Error('EMPLOYEE_CUSTOMER_IDENTITY_WRITE_FORBIDDEN');
    }
    throw new Error('EMPLOYEE_DOCUMENT_PATH_NOT_APPROVED');
  }

  return Object.freeze({
    mode: 'employee-store-write-plan',
    storeId: contract.session.storeId,
    executed: false,
    writes: Object.freeze(writes)
  });
}

module.exports = { createEmployeeStoreWritePlan };
