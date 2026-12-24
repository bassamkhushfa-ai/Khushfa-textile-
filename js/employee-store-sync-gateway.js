'use strict';

/*
 * Contract-only prototype. This is not a Firebase adapter or security boundary.
 * Firestore Rules must independently enforce membership and field restrictions.
 */
const { createStoreSyncContract } = require('./store-sync-contract');
const { validateEmployeeProjection } = require('./employee-projection-guard');

const EMPLOYEE_OPERATIONAL_COLLECTIONS = Object.freeze([
  'sales', 'inventory', 'movements'
]);
const EMPLOYEE_READ_ONLY_COLLECTIONS = Object.freeze([
  'customerAccounts'
]);
const CUSTOMER_IDENTITY_FIELDS = new Set([
  'id', 'customerKey', 'name', 'phone'
]);

function validateCustomerIdentity(id, projection) {
  validateEmployeeProjection(projection);
  const keys = Object.keys(projection);
  if (keys.some(key => !CUSTOMER_IDENTITY_FIELDS.has(key)) ||
      !keys.includes('id') || !keys.includes('customerKey') ||
      !keys.includes('name')) {
    throw new Error('CUSTOMER_IDENTITY_SCHEMA_INVALID');
  }
  if (typeof id !== 'string' || projection.id !== id ||
      typeof projection.customerKey !== 'string' || !projection.customerKey.trim() ||
      typeof projection.name !== 'string' || !projection.name.trim() ||
      (Object.hasOwn(projection, 'phone') && typeof projection.phone !== 'string')) {
    throw new Error('CUSTOMER_IDENTITY_SCHEMA_INVALID');
  }
}

function createEmployeeStoreSyncGateway(session) {
  const contract = createStoreSyncContract(session);
  const isEmployee = contract.session.role === 'employee';

  function employeeReadPath(collection, id, projection) {
    if (!isEmployee) throw new Error('EMPLOYEE_GATEWAY_ROLE_REQUIRED');
    if (!EMPLOYEE_OPERATIONAL_COLLECTIONS.includes(collection) &&
        !EMPLOYEE_READ_ONLY_COLLECTIONS.includes(collection)) {
      throw new Error('EMPLOYEE_COLLECTION_NOT_APPROVED');
    }
    if (EMPLOYEE_READ_ONLY_COLLECTIONS.includes(collection)) {
      validateCustomerIdentity(id, projection);
    } else {
      validateEmployeeProjection(projection);
    }
    return contract.publicDocumentPath(collection, id);
  }

  function employeeWritePath(collection, id, projection) {
    if (!isEmployee) throw new Error('EMPLOYEE_GATEWAY_ROLE_REQUIRED');
    if (!EMPLOYEE_OPERATIONAL_COLLECTIONS.includes(collection)) {
      throw new Error('EMPLOYEE_COLLECTION_READ_ONLY');
    }
    validateEmployeeProjection(projection);
    return contract.publicDocumentPath(collection, id);
  }

  function managerPrivatePath(collection, id) {
    if (isEmployee) throw new Error('PRIVATE_FINANCE_FORBIDDEN');
    return contract.privateDocumentPath(collection, id);
  }

  return Object.freeze({
    session: contract.session,
    employeeReadPath,
    employeeWritePath,
    managerPrivatePath
  });
}

module.exports = {
  EMPLOYEE_OPERATIONAL_COLLECTIONS,
  EMPLOYEE_READ_ONLY_COLLECTIONS,
  createEmployeeStoreSyncGateway
};
