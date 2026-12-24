'use strict';

const assert = require('node:assert/strict');
const { reconcileSnapshots } = require('../js/financial-reconciliation');

const names = ['jobs','fabs','cats','whs','whf','inv','invg','stk','stkg','mov','sal','pur'];
const makeSnapshot = () => Object.fromEntries(names.map(name => [name, []]));
const source = makeSnapshot();
source.stk = [{ id: 'mat-1', name: 'بالمن/1', rolls: [{ id: 'r-1', warehouse: 1, meters: 12, cost: 8.5 }] }];
source.sal = [{
  id: 'sale-1', total: 60, void: false,
  lines: [{ id: 'line-1', mid: 'mat-1', q: 5, p: 12, c: 8.5 }]
}];
source.pur = [{ id: 'purchase-1', total: 42.5 }];
source.sal.push({ id: 'customer-1', type: 'customerAccount', openingBalance: 100, currency: 'USD' });
source.sal.push({ id: 'payment-1', type: 'customerPayment', amount: 25, currency: 'USD' });

const clone = value => JSON.parse(JSON.stringify(value));
const target = clone(source);
const beforeSource = JSON.stringify(source);
const beforeTarget = JSON.stringify(target);

const ok = reconcileSnapshots(source, target, names);
assert.equal(ok.passed, true);
assert.equal(ok.writesPerformed, 0);
assert.equal(ok.collectionCount, 12);
assert.equal(ok.collections.find(x => x.collection === 'stk').sourceCount, 1);
assert.equal(ok.collections.find(x => x.collection === 'sal').sourceCount, 3);
assert.equal(JSON.stringify(source), beforeSource, 'source snapshot must remain unchanged');
assert.equal(JSON.stringify(target), beforeTarget, 'target snapshot must remain unchanged');

const changedCost = clone(target);
changedCost.sal[0].lines[0].c = 9;
const costReport = reconcileSnapshots(source, changedCost, names);
assert.equal(costReport.passed, false);
assert.ok(costReport.errors.some(e => e.collection === 'sal' && e.id === 'sale-1' && e.code === 'RECORD_CONTENT_MISMATCH'),
  'historical line cost snapshot changes must fail');

const missing = clone(target);
missing.stk = [];
assert.ok(reconcileSnapshots(source, missing, names).errors.some(e => e.code === 'MISSING_TARGET_ID'));

const extra = clone(target);
extra.pur.push({ id: 'unexpected-purchase' });
assert.ok(reconcileSnapshots(source, extra, names).errors.some(e => e.code === 'UNEXPECTED_TARGET_ID'));

const duplicate = clone(target);
duplicate.sal.push(clone(duplicate.sal[0]));
assert.ok(reconcileSnapshots(source, duplicate, names).errors.some(e => e.code === 'DUPLICATE_TARGET_ID'));

const invalid = clone(target);
invalid.mov = [{ meters: 2 }];
assert.ok(reconcileSnapshots(source, invalid, names).errors.some(e => e.code === 'TARGET_ID_MISSING_OR_INVALID'));

const mismatchVoid = clone(target);
mismatchVoid.sal[0].void = true;
assert.ok(reconcileSnapshots(source, mismatchVoid, names).errors.some(e => e.code === 'RECORD_CONTENT_MISMATCH'));

assert.throws(() => reconcileSnapshots(source, target, []), /RECONCILIATION_INPUT_REQUIRED/);
console.log('financial-reconciliation tests passed');
