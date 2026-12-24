'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeStoreSyncGateway } = require('../js/employee-store-sync-gateway');

const employee = {
  uid: 'employee-uid', storeId: 'manager-uid', role: 'employee',
  membershipActive: true, emailVerified: true
};
const manager = {
  uid: 'manager-uid', storeId: 'manager-uid', role: 'manager',
  membershipActive: true, emailVerified: true
};

test('employee can access validated operational sales, inventory and movements', () => {
  const gateway = createEmployeeStoreSyncGateway(employee);
  assert.equal(gateway.employeeReadPath('sales', 's-1', {
    salePrice: 15, quantity: 2,
    priceEdits: [{ oldSalePrice: 12, newSalePrice: 15 }]
  }), 'stores/manager-uid/sales/s-1');
  assert.equal(gateway.employeeWritePath('inventory', 'fabric-1', {
    name: 'بالمن/1', salePrice: 20, quantity: 10
  }), 'stores/manager-uid/inventory/fabric-1');
  assert.equal(gateway.employeeReadPath('movements', 'm-1', {
    quantity: 2, type: 'sale'
  }), 'stores/manager-uid/movements/m-1');
});

test('employee can read identity-only customer accounts but cannot write them', () => {
  const gateway = createEmployeeStoreSyncGateway(employee);
  const identity = {
    id: 'account-1', customerKey: 'customer-1',
    name: 'زبون تجريبي', phone: '0990000000'
  };
  assert.equal(gateway.employeeReadPath('customerAccounts', 'account-1', identity),
    'stores/manager-uid/customerAccounts/account-1');
  assert.throws(() => gateway.employeeWritePath('customerAccounts', 'account-1', identity),
    /EMPLOYEE_COLLECTION_READ_ONLY/);
});

test('customer identity reads enforce exact fields, required values and document id binding', () => {
  const gateway = createEmployeeStoreSyncGateway(employee);
  const identity = {
    id: 'account-1', customerKey: 'customer-1',
    name: 'زبون تجريبي', phone: '0990000000'
  };
  assert.throws(() => gateway.employeeReadPath('customerAccounts', 'account-1', {
    ...identity, openingBalance: 500
  }), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
  assert.throws(() => gateway.employeeReadPath('customerAccounts', 'different-id', identity),
    /CUSTOMER_IDENTITY_SCHEMA_INVALID/);
  assert.throws(() => gateway.employeeReadPath('customerAccounts', 'account-1', {
    id: 'account-1', customerKey: '', name: 'زبون'
  }), /CUSTOMER_IDENTITY_SCHEMA_INVALID/);
  assert.throws(() => gateway.employeeReadPath('customerAccounts', 'account-1', {
    ...identity, notes: 'unexpected private metadata'
  }), /CUSTOMER_IDENTITY_SCHEMA_INVALID/);
});

test('employee gateway rejects purchase costs and profits before returning a path', () => {
  const gateway = createEmployeeStoreSyncGateway(employee);
  assert.throws(() => gateway.employeeReadPath('sales', 's-2', {
    lines: [{ salePrice: 15, purchaseCost: 8 }]
  }), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
  assert.throws(() => gateway.employeeWritePath('inventory', 'f-2', {
    supplier: { amount: 100 }
  }), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
  assert.throws(() => gateway.employeeReadPath('sales', 's-3', {
    profit: 30
  }), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
});

test('employee gateway denies private finance and unreviewed collections', () => {
  const gateway = createEmployeeStoreSyncGateway(employee);
  assert.throws(() => gateway.managerPrivatePath('purchases', 'p-1'),
    /PRIVATE_FINANCE_FORBIDDEN/);
  assert.throws(() => gateway.employeeReadPath('customerLedger', 'c-1', {
    balance: 10
  }), /EMPLOYEE_COLLECTION_NOT_APPROVED/);
  assert.throws(() => gateway.employeeReadPath('jobs', 'j-1', {
    description: 'job'
  }), /EMPLOYEE_COLLECTION_NOT_APPROVED/);
});

test('manager retains access to private finance paths, not employee gateway methods', () => {
  const gateway = createEmployeeStoreSyncGateway(manager);
  assert.equal(gateway.managerPrivatePath('privateFinanceSales', 's-1'),
    'stores/manager-uid/privateFinanceSales/s-1');
  assert.throws(() => gateway.employeeReadPath('sales', 's-1', {
    salePrice: 12
  }), /EMPLOYEE_GATEWAY_ROLE_REQUIRED/);
});
