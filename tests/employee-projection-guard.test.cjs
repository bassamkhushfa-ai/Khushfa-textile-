'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateEmployeeProjection } = require('../js/employee-projection-guard');

test('employee projection allows sale prices and price edit history', () => {
  assert.equal(validateEmployeeProjection({
    invoiceNo: 'S-100',
    lines: [{ material: 'بالمن/1', quantity: 3, salePrice: 12, total: 36 }],
    priceEdits: [{ lineId: 'l1', oldSalePrice: 10, newSalePrice: 12 }],
    customerAccount: { customerId: 'c1', balance: 50 }
  }), true);
});

test('employee projection rejects financial fields at every nesting depth', () => {
  for (const payload of [
    { cost: 5 },
    { purchasePrice: 5 },
    { lines: [{ purchase_cost: 5 }] },
    { nested: { grossProfit: 10 } },
    { roll: { materialCost: 4 } },
    { supplier: { amount: 10 } }
  ]) {
    assert.throws(() => validateEmployeeProjection(payload), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
  }
});

test('invalid projections and cyclic payloads fail closed', () => {
  assert.throws(() => validateEmployeeProjection(null), /INVALID_PROJECTION/);
  assert.throws(() => validateEmployeeProjection([]), /INVALID_PROJECTION/);
  const cyclic = {}; cyclic.self = cyclic;
  assert.throws(() => validateEmployeeProjection(cyclic), /CYCLIC_PAYLOAD/);
});
