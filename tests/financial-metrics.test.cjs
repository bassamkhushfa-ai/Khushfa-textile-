'use strict';
const assert = require('node:assert/strict');
const { inventoryTotals, invoiceTotals, customerBalances, reconcileFinancials } = require('../js/financial-metrics');

const source = {
  rolls: [
    { materialId: 'm1', rollId: 'r1', warehouse: 1, remainingMeters: 12.5 },
    { materialId: 'm1', rollId: 'r2', warehouse: 2, remainingMeters: 8 }
  ],
  sales: [{
    id: 's1',
    discount: 5,
    lines: [
      { q: 5, p: 12, c: 8.5 },
      { q: 2, p: 10, c: 7 }
    ]
  }],
  customerLedger: [
    { customerId: 'c1', currency: 'USD', kind: 'opening', amount: 100 },
    { customerId: 'c1', currency: 'USD', kind: 'charge', amount: 30 },
    { customerId: 'c1', currency: 'USD', kind: 'payment', amount: 25 },
    { customerId: 'c1', currency: 'USD', kind: 'charge', amount: 500, void: true }
  ]
};
const clone = x => JSON.parse(JSON.stringify(x));
const target = clone(source);

assert.equal(inventoryTotals(source.rolls).get('m1|r1|1'), 12.5);
assert.equal(invoiceTotals(source.sales).totals.get('s1'), 75);
assert.equal(invoiceTotals(source.sales).profits.get('s1'), 18.5);
const externalInvoice = invoiceTotals([{
  id: 'external-sale', discount: 2,
  lines: [
    { q: 2, p: 10, c: 5 },
    { q: 1, p: 20, c: null, external: true }
  ]
}]);
assert.equal(externalInvoice.totals.get('external-sale'), 38);
assert.equal(externalInvoice.profits.get('external-sale'), 8);
assert.equal(externalInvoice.profitCompleteness.get('external-sale'), false);
assert.equal(customerBalances(source.customerLedger).get('c1|USD'), 105);
assert.equal(customerBalances([{ customerId: 'c2', currency: 'USD', kind: 'payment', amount: 25 }]).get('c2|USD'), 0);
assert.equal(reconcileFinancials(source, target).passed, true);
const profitFlagChanged = clone(target);
profitFlagChanged.sales[0].lines[0].external = true;
assert.ok(reconcileFinancials(source, profitFlagChanged).mismatches.some(x => x.code === 'PROFIT_COMPLETENESS_MISMATCH'));

const changedMeters = clone(target);
changedMeters.rolls[0].remainingMeters = 11.5;
assert.ok(reconcileFinancials(source, changedMeters).mismatches.some(x => x.code === 'INVENTORY_METERS_MISMATCH'));

const changedHistoricalCost = clone(target);
changedHistoricalCost.sales[0].lines[0].c = 9;
assert.ok(reconcileFinancials(source, changedHistoricalCost).mismatches.some(x => x.code === 'HISTORICAL_PROFIT_MISMATCH'));

const changedBalance = clone(target);
changedBalance.customerLedger[2].amount = 20;
assert.ok(reconcileFinancials(source, changedBalance).mismatches.some(x => x.code === 'CUSTOMER_BALANCE_MISMATCH'));

const changedSaleTotal = clone(target);
changedSaleTotal.sales[0].lines[0].p = 13;
assert.ok(reconcileFinancials(source, changedSaleTotal).mismatches.some(x => x.code === 'INVOICE_TOTAL_MISMATCH'));

assert.throws(() => invoiceTotals([{ id: 'bad', lines: [{ q: 1, p: 2 }] }]), /INVALID_HISTORICAL_LINE_COST/);
assert.throws(() => invoiceTotals([{ id: 'bad-external-flag', lines: [{ q: 1, p: 2, external: false }] }]), /INVALID_HISTORICAL_LINE_COST/);
assert.equal(invoiceTotals([{ id: 'voided', void: true, lines: [] }]).totals.has('voided'), false);
assert.throws(() => customerBalances([{ customerId: 'c1', currency: 'USD', kind: 'mystery', amount: 1 }]), /UNKNOWN_CUSTOMER_LEDGER_KIND/);
console.log('financial-metrics tests passed');
