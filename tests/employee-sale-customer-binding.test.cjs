'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bindEmployeeSaleCustomer } = require('../js/employee-sale-customer-binding');

test('employee sale draft binds selected registered identity by stable key', () => {
  const draft = { kind: 'ws', lines: [{ mid: 'm1', q: '2', p: '10' }] };
  const identities = [
    { id: 'a1', customerKey: 'key-1', name: 'زبون أول', phone: '0991' },
    { id: 'a2', customerKey: 'key-2', name: 'زبون ثان' }
  ];
  const result = bindEmployeeSaleCustomer(draft, identities, 'key-2');
  assert.deepEqual(result, {
    kind: 'ws', lines: [{ mid: 'm1', q: '2', p: '10' }],
    cust: 'زبون ثان', customerKey: 'key-2', phone: ''
  });
  assert.equal(Object.isFrozen(result), true);
  assert.equal(draft.customerKey, undefined);
});

test('employee sale binding rejects absent, duplicate and malformed identities', () => {
  assert.throws(() => bindEmployeeSaleCustomer({}, [], ''), /CUSTOMER_KEY_REQUIRED/);
  assert.throws(() => bindEmployeeSaleCustomer({}, [], 'missing'), /CUSTOMER_NOT_AVAILABLE/);
  assert.throws(() => bindEmployeeSaleCustomer({}, [
    { customerKey: 'same', name: 'أ' }, { customerKey: 'same', name: 'ب' }
  ], 'same'), /DUPLICATE_CUSTOMER_KEY/);
  assert.throws(() => bindEmployeeSaleCustomer(null, [], 'key'), /SALE_DRAFT_REQUIRED/);
  assert.throws(() => bindEmployeeSaleCustomer({}, null, 'key'), /CUSTOMER_IDENTITIES_REQUIRED/);
});

test('binding copies only identity values and never imports finance fields', () => {
  const result = bindEmployeeSaleCustomer(
    { kind: 'rt' },
    [{ customerKey: 'key', name: 'زبون', phone: '0999' }],
    'key'
  );
  assert.deepEqual(Object.keys(result).sort(), ['cust', 'customerKey', 'kind', 'phone']);
  assert.equal(result.balance, undefined);
  assert.equal(result.openingBalance, undefined);
});
