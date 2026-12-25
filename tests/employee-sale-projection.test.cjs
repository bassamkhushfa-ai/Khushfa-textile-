'use strict';
const assert = require('node:assert/strict');
const { projectEmployeeSale } = require('../js/employee-sale-projection');

const legacy = {
  id: 's-1', no: '105', ts: 123, d: '2026-12-24',
  cust: 'Customer', customerKey: 'customer-key-1', phone: '123', kind: 'ws', currency: 'USD',
  disc: '0', paid: '10', note: 'note', void: false,
  privateMargin: '999', cost: '100', profit: '50',
  lines: [{
    mid: 'm-1', rid: 'r-1', name: 'بالمن 1', num: '1', roll: 'رول 1',
    external: false, q: '2', p: '25', c: '12', buy: '12',
    purchaseCost: '12', hiddenFinance: { net: '20' }
  }],
  priceEdits: [{
    lineIndex: 0, item: 'بالمن 1', oldPrice: '20',
    newPrice: '25', at: 456, costImpact: '10'
  }],
  futureUnknownField: { profit: '999' }
};
const before = JSON.stringify(legacy);
const projection = projectEmployeeSale(legacy);

assert.deepEqual(JSON.parse(JSON.stringify(legacy)), JSON.parse(before));
assert.equal(projection.id, 's-1');
assert.equal(projection.customerKey, 'customer-key-1');
assert.equal(projection.paid, undefined, 'employee sale views must not expose payment amounts');
assert.equal(projection.lines[0].p, '25');
assert.equal(projection.lines[0].c, undefined);
assert.equal(projection.lines[0].buy, undefined);
assert.equal(projection.lines[0].purchaseCost, undefined);
assert.equal(projection.lines[0].hiddenFinance, undefined);
assert.equal(projection.cost, undefined);
assert.equal(projection.profit, undefined);
assert.equal(projection.privateMargin, undefined);
assert.equal(projection.futureUnknownField, undefined);
assert.deepEqual(projection.priceEdits, [{
  lineIndex: 0, item: 'بالمن 1', oldPrice: '20', newPrice: '25', at: 456
}]);
assert.equal(projection.priceEdits[0].newPrice, '25');

assert.throws(() => projectEmployeeSale(null), /INVALID_SALE_RECORD/);
assert.throws(() => projectEmployeeSale({ id: 'missing-lines' }), /SALE_LINES_REQUIRED/);
assert.throws(() => projectEmployeeSale({ id: 'bad-line', lines: [null] }), /INVALID_SALE_LINE/);
assert.throws(() => projectEmployeeSale({
  id: 'bad-history', lines: [], priceEdits: [{ oldPrice: { value: '3' } }]
}), /INVALID_EMPLOYEE_SALE_FIELD/);
console.log('employee sale allowlist projection tests: PASS');
