'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createStoreSyncContract } = require('../js/store-sync-contract');

const manager = {
  uid: 'manager-uid',
  storeId: 'manager-uid',
  role: 'manager',
  membershipActive: true,
  emailVerified: true
};
const employee = {
  uid: 'employee-uid',
  storeId: 'manager-uid',
  role: 'employee',
  membershipActive: true,
  emailVerified: true
};

test('manager and employee address the same store operational collections', () => {
  const m = createStoreSyncContract(manager);
  const e = createStoreSyncContract(employee);
  assert.equal(m.publicCollectionPath('sales'), 'stores/manager-uid/sales');
  assert.equal(e.publicCollectionPath('sales'), 'stores/manager-uid/sales');
  assert.equal(e.publicDocumentPath('inventory', 'fabric-1'),
    'stores/manager-uid/inventory/fabric-1');
});

test('employee cannot construct private finance paths', () => {
  const e = createStoreSyncContract(employee);
  assert.throws(() => e.privateCollectionPath('privateFinanceSales'),
    /PRIVATE_FINANCE_FORBIDDEN/);
  assert.throws(() => e.privateDocumentPath('purchases', 'p-1'),
    /PRIVATE_FINANCE_FORBIDDEN/);
});

test('manager can address private finance collections', () => {
  const m = createStoreSyncContract(manager);
  assert.equal(m.privateCollectionPath('privateFinanceSales'),
    'stores/manager-uid/privateFinanceSales');
  assert.equal(m.privateDocumentPath('privateFinanceInventory', 'fabric-1'),
    'stores/manager-uid/privateFinanceInventory/fabric-1');
});

test('unknown or mismatched collection access is denied', () => {
  const e = createStoreSyncContract(employee);
  assert.throws(() => e.publicCollectionPath('privateFinanceSales'),
    /COLLECTION_ACCESS_DENIED/);
  assert.throws(() => e.publicCollectionPath('users'),
    /COLLECTION_ACCESS_DENIED/);
  assert.throws(() => e.privateCollectionPath('sales'),
    /COLLECTION_ACCESS_DENIED/);
});

test('inactive membership and unverified email fail closed', () => {
  assert.throws(() => createStoreSyncContract({
    ...employee, membershipActive: false
  }), /MEMBERSHIP_INACTIVE/);
  assert.throws(() => createStoreSyncContract({
    ...employee, emailVerified: false
  }), /EMAIL_NOT_VERIFIED/);
});

test('invalid document ids are rejected', () => {
  const e = createStoreSyncContract(employee);
  assert.throws(() => e.publicDocumentPath('sales', '../private'),
    /INVALID_DOCUMENT_ID/);
  assert.throws(() => e.publicDocumentPath('sales', ''),
    /INVALID_DOCUMENT_ID/);
});

test('legacy user-scoped data is not rewritten or addressed by this contract', () => {
  const e = createStoreSyncContract(employee);
  assert.equal(e.publicCollectionPath('sales'), 'stores/manager-uid/sales');
  assert.equal(e.session.uid, 'employee-uid');
  assert.notEqual(e.publicCollectionPath('sales'), 'users/manager-uid/sal');
});
