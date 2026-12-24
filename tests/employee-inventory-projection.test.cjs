'use strict';
const assert = require('node:assert/strict');
const { projectEmployeeInventory } = require('../js/employee-inventory-projection');

const source = [{
  id: 'mat-1', gid: 'grp-1', name: 'بالمن 1', num: '1',
  warehouse: '1', open: '20', ws: '12', rt: '15', min: '2',
  buy: '8.5', purchasePrice: 99, profit: 10,
  unknownPrivate: { cost: 7, nested: { margin: 3 } },
  rolls: [
    { id: 'roll-1', name: 'رول 1', open: '15', warehouse: '1', buy: '8.5', cost: 22 },
    { id: 'roll-2', name: 'رول 2', open: '5', warehouse: '2', buy: '9', finance: { profit: 1 } }
  ]
}, {
  id: 'external-1', gid: 'order', name: 'Fabric', num: '4',
  open: '0', external: true, rolls: [], buy: '', unknown: 'discard'
}];
const before = JSON.stringify(source);
const projected = projectEmployeeInventory(source);

assert.equal(JSON.stringify(source), before, 'source must not be mutated');
assert.equal(projected[0].id, 'mat-1');
assert.equal(projected[0].gid, 'grp-1');
assert.equal(projected[0].warehouse, '1');
assert.equal(projected[0].ws, '12');
assert.equal(projected[0].rt, '15');
assert.equal(projected[0].rolls[0].id, 'roll-1');
assert.equal(projected[0].rolls[0].open, '15');
assert.equal(projected[0].rolls[1].warehouse, '2');
assert.equal(projected[0].buy, undefined);
assert.equal(projected[0].purchasePrice, undefined);
assert.equal(projected[0].profit, undefined);
assert.equal(projected[0].unknownPrivate, undefined);
assert.equal(projected[0].rolls[0].buy, undefined);
assert.equal(projected[0].rolls[0].cost, undefined);
assert.equal(projected[0].rolls[1].finance, undefined);
assert.equal(projected[1].external, true);
assert.equal(projected[1].rolls.length, 0);
assert.equal(projected[1].buy, undefined);

assert.throws(() => projectEmployeeInventory({}), /INVENTORY_RECORDS_REQUIRED/);
assert.throws(() => projectEmployeeInventory([null]), /INVALID_EMPLOYEE_MATERIAL/);
assert.throws(() => projectEmployeeInventory([{ id: 'x', rolls: {} }]), /INVALID_EMPLOYEE_ROLLS/);
assert.throws(() => projectEmployeeInventory([{ id: 'x', rolls: [{ name: 'missing id' }] }]), /EMPLOYEE_ROLL_ID_REQUIRED/);
assert.throws(() => projectEmployeeInventory([{ id: 'x', warehouse: {} }]), /INVALID_EMPLOYEE_INVENTORY_FIELD/);
console.log('employee inventory projection tests passed');
