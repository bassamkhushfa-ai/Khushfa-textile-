'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { projectEmployeeFabs } = require('../js/employee-fabs-projection');

test('keeps only customer identity and sofa-fabric operational details', () => {
  const source = [{ id: 12, cust: 'Customer', phone: '123', date: '2026-12-25',
    name: 'Fabric', num: '2', meters: '8', inv: '500', disc: '20', paid: '100',
    paid2: '50', del: 'delivery', items: [{ name: 'Velvet', num: '1', meters: '8', price: '60', cost: '30' }] }];
  const before = JSON.stringify(source);
  const rows = projectEmployeeFabs(source);
  assert.equal(JSON.stringify(source), before);
  assert.equal(rows[0].cust, 'Customer');
  assert.equal(rows[0].items[0].meters, '8');
  assert.equal(rows[0].items[0].price, undefined);
  for (const key of ['inv','disc','paid','paid2','del']) assert.equal(rows[0][key], undefined);
});
test('rejects invalid IDs, nested values, duplicate IDs and malformed items', () => {
  assert.throws(() => projectEmployeeFabs([{ id: 'a/b' }]), /EMPLOYEE_FAB_ID_INVALID/);
  assert.throws(() => projectEmployeeFabs([{ id: 'x', phone: { value: '1' } }]), /EMPLOYEE_FAB_FIELD_INVALID/);
  assert.throws(() => projectEmployeeFabs([{ id: 'x' }, { id: 'x' }]), /EMPLOYEE_FAB_ID_DUPLICATE/);
  assert.throws(() => projectEmployeeFabs([{ id: 'x', items: {} }]), /EMPLOYEE_FAB_ITEMS_INVALID/);
});
