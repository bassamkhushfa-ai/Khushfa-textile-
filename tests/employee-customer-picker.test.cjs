'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildEmployeeCustomerChoices } = require('../js/employee-customer-picker');

test('employee picker returns only registered customer identity fields', () => {
  const input = [
    { id: 'a1', customerKey: 'key-1', name: 'زبون أول', phone: '0991' },
    { id: 'a2', customerKey: 'key-2', name: 'زبون ثان' }
  ];
  const choices = buildEmployeeCustomerChoices(input);
  assert.deepEqual(choices, [
    { id: 'a1', customerKey: 'key-1', name: 'زبون أول', phone: '0991' },
    { id: 'a2', customerKey: 'key-2', name: 'زبون ثان' }
  ]);
  assert.equal(Object.isFrozen(choices), true);
  assert.equal(Object.isFrozen(choices[0]), true);
  assert.deepEqual(input[0], {
    id: 'a1', customerKey: 'key-1', name: 'زبون أول', phone: '0991'
  });
});

test('employee picker rejects financial, ledger and arbitrary fields', () => {
  for (const extra of [
    { balance: 100 }, { openingBalance: 20 }, { payments: 10 },
    { ledger: [] }, { notes: 'private' }, { profit: 5 }
  ]) {
    assert.throws(() => buildEmployeeCustomerChoices([{
      id: 'a1', customerKey: 'key-1', name: 'زبون', ...extra
    }]), /CUSTOMER_IDENTITY_FIELD_NOT_ALLOWED/);
  }
});

test('employee picker rejects missing identity, duplicates and invalid containers', () => {
  assert.throws(() => buildEmployeeCustomerChoices(null), /CUSTOMER_IDENTITIES_REQUIRED/);
  assert.throws(() => buildEmployeeCustomerChoices([{ id: 'a', name: 'زبون' }]),
    /CUSTOMER_IDENTITY_REQUIRED_FIELDS/);
  assert.throws(() => buildEmployeeCustomerChoices([
    { id: 'a', customerKey: 'same', name: 'أ' },
    { id: 'b', customerKey: 'same', name: 'ب' }
  ]), /DUPLICATE_CUSTOMER_IDENTITY/);
});
