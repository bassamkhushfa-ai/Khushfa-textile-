'use strict';
const assert = require('node:assert/strict');
const { projectEmployeeMovements } = require('../js/employee-movement-projection');

const source = [
  { id: 'm1', mid: 'mat1', rid: 'roll1', t: 'in', q: '12', ts: 100, d: '2026-12-25', note: 'فاتورة شراء — مورد سري', buy: 8, cost: 96, supplier: 'private' },
  { id: 'm2', mid: 'mat1', rid: 'roll1', t: 'out', q: '3', ts: 200, d: '2026-12-25', note: 'ملاحظة داخلية' },
  { id: 'm3', mid: 'mat1', rid: 'roll1', t: 'adj', q: '-2', ts: 300, d: '2026-12-25', profit: 10 }
];
const before = JSON.stringify(source);
const projected = projectEmployeeMovements(source);
assert.equal(JSON.stringify(source), before);
assert.equal(projected.length, 3);
assert.equal(projected[0].id, 'm1');
assert.equal(projected[0].mid, 'mat1');
assert.equal(projected[0].rid, 'roll1');
assert.equal(projected[0].t, 'in');
assert.equal(projected[0].q, '12');
assert.equal(projected[1].t, 'out');
assert.equal(projected[2].t, 'adj');
assert.equal(projected[2].q, '-2');
for (const movement of projected) {
  assert.equal(movement.note, undefined);
  assert.equal(movement.buy, undefined);
  assert.equal(movement.cost, undefined);
  assert.equal(movement.supplier, undefined);
  assert.equal(movement.profit, undefined);
}
assert.throws(() => projectEmployeeMovements({}), /MOVEMENTS_REQUIRED/);
assert.throws(() => projectEmployeeMovements([{ id: 'x', mid: 'm', t: 'unknown', q: 1 }]), /INVALID_EMPLOYEE_MOVEMENT_TYPE/);
assert.throws(() => projectEmployeeMovements([{ id: 'x', mid: 'm', t: 'in', q: 'abc' }]), /INVALID_EMPLOYEE_MOVEMENT_QUANTITY/);
assert.throws(() => projectEmployeeMovements([{ id: 'x', mid: 'm', t: 'in', q: {} }]), /INVALID_EMPLOYEE_MOVEMENT_FIELD/);
console.log('employee movement projection tests passed');
