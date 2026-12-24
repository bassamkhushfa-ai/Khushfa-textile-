'use strict';
const assert = require('node:assert/strict');
const { projectEmployeeStockGroups } = require('../js/employee-stock-group-projection');
const source = [
  { id: 'g1', name: 'بالمن', buy: 10, finance: { profit: 2 }, hidden: true },
  { id: 'g2', name: 'Order', privateData: 'discard' }
];
const before = JSON.stringify(source);
const result = projectEmployeeStockGroups(source);
assert.equal(JSON.stringify(source), before);
assert.deepEqual(result, [{ id: 'g1', name: 'بالمن' }, { id: 'g2', name: 'Order' }]);
assert.throws(() => projectEmployeeStockGroups({}), /STOCK_GROUPS_REQUIRED/);
assert.throws(() => projectEmployeeStockGroups([{ name: 'missing id' }]), /EMPLOYEE_STOCK_GROUP_ID_REQUIRED/);
assert.throws(() => projectEmployeeStockGroups([{ id: 'g', name: '' }]), /STOCK_GROUP_NAME_REQUIRED/);
assert.throws(() => projectEmployeeStockGroups([{ id: 'g', name: 'A' }, { id: 'g', name: 'B' }]), /DUPLICATE_EMPLOYEE_STOCK_GROUP_ID/);
console.log('employee stock group projection tests passed');
