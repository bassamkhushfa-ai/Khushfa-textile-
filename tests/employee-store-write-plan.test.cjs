'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeStoreWritePlan } = require('../js/employee-store-write-plan');

const session = {
  uid: 'employee-uid', storeId: 'manager-uid', role: 'employee',
  membershipActive: true, emailVerified: true
};

function projection(documents) {
  return {
    mode: 'employee-store-document-projection',
    storeId: 'manager-uid',
    readOnly: true,
    writesPerformed: 0,
    documents
  };
}

test('creates a scoped non-executing plan for approved operational documents', () => {
  const result = createEmployeeStoreWritePlan(session, projection([
    { path: 'stores/manager-uid/sales/s-1', data: { id: 's-1', no: '1', ts: 1 } },
    { path: 'stores/manager-uid/sales/s-1/lines/line-000001',
      data: { name: 'Fabric', q: 2, p: 10 } },
    { path: 'stores/manager-uid/inventory/m-1', data: { id: 'm-1', name: 'Fabric' } },
    { path: 'stores/manager-uid/inventory/m-1/rolls/r-1',
      data: { id: 'r-1', name: 'Roll' } },
    { path: 'stores/manager-uid/movements/mv-1',
      data: { id: 'mv-1', mid: 'm-1', t: 'out', q: 2 } },
    { path: 'stores/manager-uid/sales/s-1/priceEdits/e-1',
      data: { lineIndex: 0, oldPrice: 8, newPrice: 10, at: 2 } }
  ]));

  assert.equal(result.executed, false);
  assert.equal(result.writes.length, 6);
  assert.equal(result.writes[0].operation, 'set');
  assert.equal(result.writes[5].operation, 'create');
  assert.ok(result.writes.every(x => x.path.startsWith('stores/manager-uid/')));
});

test('rejects another store, customer identity writes, private and unknown paths', () => {
  assert.throws(() => createEmployeeStoreWritePlan(session, projection([
    { path: 'stores/other-store/sales/s-1', data: { id: 's-1', no: '1', ts: 1 } }
  ])), /EMPLOYEE_STORE_SCOPE_MISMATCH|EMPLOYEE_DOCUMENT_INVALID/);

  assert.throws(() => createEmployeeStoreWritePlan(session, projection([
    { path: 'stores/manager-uid/customerAccounts/c-1',
      data: { id: 'c-1', customerKey: 'key', name: 'Customer' } }
  ])), /EMPLOYEE_CUSTOMER_IDENTITY_WRITE_FORBIDDEN/);

  assert.throws(() => createEmployeeStoreWritePlan(session, projection([
    { path: 'stores/manager-uid/purchases/p-1', data: { id: 'p-1' } }
  ])), /EMPLOYEE_DOCUMENT_PATH_NOT_APPROVED/);
});

test('rejects financial fields, duplicate paths and malformed plans', () => {
  assert.throws(() => createEmployeeStoreWritePlan(session, projection([
    { path: 'stores/manager-uid/sales/s-1', data: { id: 's-1', no: '1', ts: 1, buy: 8 } }
  ])), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);

  assert.throws(() => createEmployeeStoreWritePlan(session, projection([
    { path: 'stores/manager-uid/sales/s-1', data: { id: 's-1', no: '1', ts: 1, paid: 8 } }
  ])), /EMPLOYEE_DOCUMENT_FIELD_NOT_APPROVED/);

  assert.throws(() => createEmployeeStoreWritePlan(session, projection([
    { path: 'stores/manager-uid/sales/s-1', data: { id: 's-1', no: '1', ts: 1, customFlag: true } }
  ])), /EMPLOYEE_DOCUMENT_FIELD_NOT_APPROVED/);

  assert.throws(() => createEmployeeStoreWritePlan(session, projection([
    { path: 'stores/manager-uid/sales/s-1', data: { id: 'different-id', no: '1', ts: 1 } }
  ])), /EMPLOYEE_DOCUMENT_ID_MISMATCH/);

  assert.throws(() => createEmployeeStoreWritePlan(session, projection([
    { path: 'stores/manager-uid/sales/s-1', data: { id: 's-1', no: '1', ts: 1 } },
    { path: 'stores/manager-uid/sales/s-1', data: { id: 's-1', no: '1', ts: 1 } }
  ])), /DUPLICATE_EMPLOYEE_WRITE_PATH/);

  assert.throws(() => createEmployeeStoreWritePlan(session, {
    ...projection([]), writesPerformed: 1
  }), /EMPLOYEE_DOCUMENT_PROJECTION_INVALID/);
});

test('requires verified active employee session', () => {
  assert.throws(() => createEmployeeStoreWritePlan({ ...session, membershipActive: false }, projection([])),
    /MEMBERSHIP_INACTIVE/);
  assert.throws(() => createEmployeeStoreWritePlan({ ...session, emailVerified: false }, projection([])),
    /EMAIL_NOT_VERIFIED/);
  assert.throws(() => createEmployeeStoreWritePlan({ ...session, role: 'manager' }, projection([])),
    /EMPLOYEE_WRITE_PLAN_ROLE_REQUIRED/);
});
