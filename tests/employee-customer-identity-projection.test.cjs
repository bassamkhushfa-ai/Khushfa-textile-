'use strict';
const assert = require('node:assert/strict');
const { projectEmployeeCustomerIdentity } = require('../js/employee-customer-identity-projection');

const source = [
  {
    id: 'account-1', type: 'customerAccount', customerKey: 'customer-1',
    cust: 'زبون أول', phone: '0999000000', d: '2026-12-25', ts: 123,
    amount: '450', balance: '900', openingBalance: '500', payments: '50',
    note: 'ملاحظة مالية سرية', ledger: [{ amount: '400' }],
    finance: { profit: 12, purchasePrice: 8 }
  },
  { id: 'account-2', customerKey: 'customer-2', cust: 'Customer Two', phone: '' }
];
const before = JSON.stringify(source);
const result = projectEmployeeCustomerIdentity(source);

assert.equal(JSON.stringify(source), before);
assert.deepEqual(result, [
  { id: 'account-1', customerKey: 'customer-1', name: 'زبون أول', phone: '0999000000' },
  { id: 'account-2', customerKey: 'customer-2', name: 'Customer Two' }
]);
for (const record of result) {
  for (const forbidden of ['amount', 'balance', 'openingBalance', 'payments', 'note', 'ledger', 'finance', 'profit', 'purchasePrice', 'type', 'd', 'ts']) {
    assert.equal(Object.hasOwn(record, forbidden), false, 'must omit ' + forbidden);
  }
}
assert.throws(() => projectEmployeeCustomerIdentity({}), /CUSTOMER_ACCOUNTS_REQUIRED/);
assert.throws(() => projectEmployeeCustomerIdentity([{ customerKey: 'x', cust: 'A' }]), /EMPLOYEE_CUSTOMER_ACCOUNT_ID_REQUIRED/);
assert.throws(() => projectEmployeeCustomerIdentity([{ id: 'x', cust: 'A' }]), /EMPLOYEE_CUSTOMER_KEY_REQUIRED/);
assert.throws(() => projectEmployeeCustomerIdentity([{ id: 'x', customerKey: 'x' }]), /EMPLOYEE_CUSTOMER_NAME_REQUIRED/);
assert.throws(() => projectEmployeeCustomerIdentity([
  { id: 'x', customerKey: 'same', cust: 'A' },
  { id: 'y', customerKey: 'same', cust: 'B' }
]), /DUPLICATE_EMPLOYEE_CUSTOMER_KEY/);
assert.throws(() => projectEmployeeCustomerIdentity([
  { id: 'x', customerKey: 'a', cust: 'A' },
  { id: 'x', customerKey: 'b', cust: 'B' }
]), /DUPLICATE_EMPLOYEE_CUSTOMER_ACCOUNT_ID/);
console.log('employee customer identity projection tests passed');
