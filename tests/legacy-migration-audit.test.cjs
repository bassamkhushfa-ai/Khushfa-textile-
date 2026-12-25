'use strict';
const assert = require('node:assert/strict');
const { LEGACY_COLLECTIONS } = require('../js/legacy-snapshot-adapter');
const { buildLegacyAudit } = require('../js/legacy-migration-audit');

const snapshot = Object.fromEntries(LEGACY_COLLECTIONS.map(name => [name, []]));
snapshot.jobs = { 'job-1': { id: 'job-1', kind: 'curtain', saved: true, updated: 1, head: { name: 'Job' }, rooms: [] } };
snapshot.stk = [{
  id: 'mat-1', name: 'Fabric', buy: '8',
  rolls: [{ id: 'roll-1', open: '10', warehouse: '1', buy: '8' }]
}];
snapshot.sal = [
  { id: 'sale-1', no: '1', cust: 'Customer', kind: 'ws', disc: '1', paid: '4',
    lines: [{ mid: 'mat-1', rid: 'roll-1', q: '2', p: '10', c: '8' }] },
  { id: 'sale-external', no: '2', cust: '', disc: '0', paid: '0',
    lines: [{ mid: 'external-1', rid: '', q: '1', p: '20', c: '', external: true }] },
  { id: 'account-1', type: 'customerAccount', customerKey: 'customer', cust: 'Customer' },
  { id: 'opening-1', type: 'customerOpeningBalance', currency: 'USD', customerKey: 'customer', cust: 'Customer', amount: '5' },
  { id: 'payment-1', type: 'customerPayment', currency: 'USD', customerKey: 'customer', cust: 'Customer', amount: '2' }
];
snapshot.pur = [{ id: 'purchase-1', lines: [] }];

const original = JSON.stringify(snapshot);
const report = buildLegacyAudit(snapshot);
assert.equal(JSON.stringify(snapshot), original);
assert.equal(report.mode, 'legacy-source-audit-read-only');
assert.equal(report.writesPerformed, 0);
assert.equal(report.migrationReady, false);
assert.equal(report.targetCompared, false);
assert.equal(report.collections.length, 12);
assert.equal(report.inventory.rollCount, 1);
assert.equal(report.inventory.totalRemainingMeters, 8);
assert.equal(report.inventory.metersByWarehouse['1'], 8);
assert.equal(report.sales.invoiceCount, 2);
assert.equal(report.sales.netSalesTotal, 39);
assert.equal(report.sales.knownProfitTotal, 3);
assert.deepEqual(report.sales.incompleteProfitInvoiceIds, ['sale-external']);
assert.equal(report.customerAccounts.balanceTotalsByCurrency.USD, 18);
assert.equal(report.purchases.invoiceCount, 1);
assert.ok(report.limitations.length >= 3);
console.log('legacy migration audit tests passed');
