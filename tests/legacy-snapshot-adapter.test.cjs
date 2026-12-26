'use strict';
const assert = require('node:assert/strict');
const { LEGACY_COLLECTIONS, adaptLegacySnapshot } = require('../js/legacy-snapshot-adapter');
const { inventoryTotals, invoiceTotals, customerBalances } = require('../js/financial-metrics');

const empty = () => [];
const snapshot = Object.fromEntries(LEGACY_COLLECTIONS.map(name => [name, empty()]));
snapshot.jobs = {
  'job-1': { id: 'job-1', kind: 'curtain', saved: true, updated: 10, head: { name: 'Customer job', phone: '099000', deposit: '50', disc: '5' }, rooms: [{ name: 'Living room', price: { fab: '100' }, wins: [{ w: '200', h: '250', fabric: '3', photos: ['private-photo'], buy: '8' }] }] },
  'job-2': { name: 'Second job', costUsd: '2', purchasePrice: '3', nested: { profitUsd: '1' }, head: { name: 'Second job', rate: '150' }, rooms: [{ name: 'Bedroom', wins: [{ w: '100', h: '200', profit: '9' }] }] }
};
snapshot.stkg.push({ id: 'grp-1', name: 'بالمن', buy: 8, secret: { profit: 2 } });
snapshot.stk.push({
  id: 'mat-1', gid: 'grp-1', name: 'بالمن 1', num: '1', warehouse: '1', buy: '8.5', open: '20', ws: '12', rt: '15', secretCost: { profit: 4 },
  rolls: [
    { id: 'roll-1', name: 'Roll 1', open: '15', warehouse: '1', buy: '8.5', hidden: { margin: 3 } },
    { id: 'roll-2', name: 'Roll 2', open: '5', warehouse: '2', buy: '9' }
  ]
});
snapshot.mov.push(
  { id: 'mov-1', mid: 'mat-1', rid: 'roll-1', t: 'in', q: '3', note: 'فاتورة شراء — مورد سري', buy: '8.5' },
  { id: 'mov-2', mid: 'mat-1', rid: 'roll-2', t: 'adj', q: '-2', note: 'تصحيح جرد', profit: 10 }
);
snapshot.sal.push(
  { id: 'sale-1', no: '1', type: 'wholesale', kind: 'ws', cust: 'Customer', currency: 'USD', disc: '2', paid: '10',
    lines: [{ mid: 'mat-1', rid: 'roll-1', q: '4', p: '12', c: '8.5', name: 'بالمن 1' }],
    priceEdits: [{ lineIndex: 0, oldPrice: '11', newPrice: '12' }] },
  { id: 'sale-void', no: '2', void: true, lines: [{ mid: 'mat-1', rid: 'roll-2', q: '2', p: '13', c: '9' }] },
  { id: 'account-1', type: 'customerAccount', customerKey: 'customer', cust: 'Customer' },
  { id: 'opening-1', type: 'customerOpeningBalance', currency: 'USD', customerKey: 'customer', cust: 'Customer', amount: '50' },
  { id: 'payment-1', type: 'customerPayment', currency: 'USD', customerKey: 'customer', cust: 'Customer', amount: '10' },
  { id: 'deleted-1', type: 'customerAccountDeleted', customerKey: 'oldcustomer' },
  { id: 'opening-old', type: 'customerOpeningBalance', currency: 'USD', customerKey: 'oldcustomer', cust: 'Old Customer', amount: '25' },
  { id: 'payment-old', type: 'customerPayment', currency: 'USD', customerKey: 'oldcustomer', cust: 'Old Customer', amount: '5' },
  { id: 'sale-old', no: '3', type: 'wholesale', kind: 'ws', cust: 'Old Customer', currency: 'USD', disc: '0', paid: '0', lines: [{ mid: 'external-1', rid: '', q: '1', p: '20', c: '', external: true }] },
  { id: 'payment-orphan', type: 'customerPayment', currency: 'USD', customerKey: 'orphan', cust: 'Orphan', amount: '99' },
  { id: 'payment-void', type: 'customerPayment', currency: 'USD', customerKey: 'customer', cust: 'Customer', amount: '99', void: true }
);
snapshot.pur.push({ id: 'purchase-1', lines: [{ mid: 'mat-1', rid: 'roll-1', q: '3', buy: '8.5' }] });

function hasForbiddenFinanceKey(value) {
  if (Array.isArray(value)) return value.some(hasForbiddenFinanceKey);
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, child]) =>
    ['buy', 'c', 'cost', 'costusd', 'purchasecost', 'purchaseprice', 'purchasetotal', 'historicalcost', 'profit', 'profitusd', 'margin', 'grossprofit', 'netprofit'].includes(key.toLowerCase()) || hasForbiddenFinanceKey(child)
  );
}

const original = JSON.stringify(snapshot);
const result = adaptLegacySnapshot(snapshot);

assert.equal(result.mode, 'legacy-kapp-snapshot-adapter');
assert.equal(result.readOnly, true);
assert.equal(result.writesPerformed, 0);
assert.deepEqual(JSON.stringify(snapshot), original);
assert.deepEqual(result.sourceManifest.stk.ids, ['mat-1']);
assert.deepEqual(result.sourceManifest.jobs.ids, ['job-1', 'job-2']);
assert.equal(result.sourceManifest.sal.count, 11);

const employee = result.employee.collections;
assert.equal(employee.jobs['job-1'].id, 'job-1');
assert.equal(employee.jobs['job-1'].head.name, 'Customer job');
assert.equal(employee.jobs['job-1'].rooms[0].wins[0].w, '200');
assert.equal(employee.jobs['job-1'].rooms[0].wins[0].photos, undefined);
assert.equal(employee.jobs['job-1'].rooms[0].price, undefined);
assert.equal(employee.jobs['job-1'].head.deposit, undefined);
assert.equal(employee.jobs['job-1'].head.disc, undefined);
assert.equal(employee.jobs['job-2'].id, 'job-2');
assert.equal(employee.jobs['job-2'].head.rate, undefined);
assert.deepEqual(employee.stkg, [{ id: 'grp-1', name: 'بالمن' }]);
assert.equal(employee.stk[0].id, 'mat-1');
assert.equal(employee.stk[0].buy, undefined);
assert.equal(employee.stk[0].gid, 'grp-1');
assert.equal(employee.stk[0].num, '1');
assert.equal(employee.stk[0].warehouse, '1');
assert.equal(employee.stk[0].ws, '12');
assert.equal(employee.stk[0].rt, '15');
assert.equal(employee.stk[0].secretCost, undefined);
assert.equal(employee.stk[0].rolls[0].buy, undefined);
assert.equal(employee.stk[0].rolls[0].hidden, undefined);
assert.equal(employee.stk[0].rolls[0].warehouse, '1');
assert.equal(employee.mov.length, 2);
assert.equal(employee.mov[0].id, 'mov-1');
assert.equal(employee.mov[0].note, undefined);
assert.equal(employee.mov[0].buy, undefined);
assert.equal(employee.mov[1].t, 'adj');
assert.equal(employee.mov[1].q, '-2');
assert.equal(employee.mov[1].profit, undefined);
assert.equal(employee.sal.length, 3);
assert.equal(employee.sal[0].lines[0].c, undefined);
assert.equal(employee.sal[0].priceEdits[0].newPrice, '12');
assert.deepEqual(employee.customerAccounts[0], { id: 'account-1', customerKey: 'customer', name: 'Customer' });
assert.equal(employee.customerAccounts[0].amount, undefined);
assert.equal(employee.customerAccounts[0].balance, undefined);
assert.equal(Object.hasOwn(employee, 'pur'), false);
assert.equal(hasForbiddenFinanceKey(employee), false);

const finance = result.managerFinance;
assert.equal(finance.saleCosts[0].lines[0].c, 8.5);
assert.equal(finance.saleCosts[0].discount, 2);
assert.equal(finance.customerLedger.length, 4);
assert.equal(finance.customerLedger.some(entry => entry.customerId === 'oldcustomer'), false);
assert.equal(finance.customerLedger.some(entry => entry.customerId === 'orphan'), false);
assert.equal(finance.customerLedger.some(entry => entry.id === 'payment-void'), false);
assert.equal(finance.accountControlRecords[0].id, 'deleted-1');
assert.equal(finance.legacySal.length, 11);
assert.equal(finance.purchases[0].lines[0].buy, '8.5');
assert.equal(finance.rollCosts.length, 2);
assert.equal(invoiceTotals(finance.saleCosts).totals.get('sale-1'), 46);
assert.equal(invoiceTotals(finance.saleCosts).profits.get('sale-1'), 12);
assert.equal(invoiceTotals(finance.saleCosts).totals.get('sale-old'), 20);
assert.equal(invoiceTotals(finance.saleCosts).profitCompleteness.get('sale-old'), false);
assert.equal(customerBalances(finance.customerLedger).get('customer|USD'), 76);

const balances = new Map(finance.inventory.map(r => [r.rollId, r.remainingMeters]));
assert.equal(balances.get('roll-1'), 14);
assert.equal(balances.get('roll-2'), 3); // signed stock adjustment is applied
assert.equal(balances.get('roll-2'), 3); // signed inventory adjustment reduces stock; void invoice does not consume stock
assert.equal(inventoryTotals(finance.inventory).get('mat-1|roll-1|1'), 14);
assert.equal(inventoryTotals(finance.inventory).get('mat-1|roll-2|2'), 3);

assert.throws(() => adaptLegacySnapshot({ ...snapshot, pur: undefined }), /LEGACY_COLLECTION_REQUIRED:pur/);
const duplicateStockSnapshot = { ...snapshot, stk: [
  { id: '17982307144923gg7', name: 'stock-row-a' },
  { id: '17982307144923gg7', name: 'stock-row-b' }
] };
let duplicateStockError;
try {
  adaptLegacySnapshot(duplicateStockSnapshot);
} catch (error) {
  duplicateStockError = error;
}
assert.match(duplicateStockError.message, /DUPLICATE_RECORD_ID:stk:17982307144923gg7:0:1/);
assert.match(duplicateStockError.message, /same=0/);
assert.match(duplicateStockError.message, /keys0=id,name/);
assert.match(duplicateStockError.message, /keys1=id,name/);
assert.match(duplicateStockError.message, /refs=0,0,0/);
const identicalDuplicateSnapshot = { ...snapshot, stk: [snapshot.stk[0], JSON.parse(JSON.stringify(snapshot.stk[0]))] };
const identicalDuplicateOriginal = JSON.stringify(identicalDuplicateSnapshot);
const identicalDuplicateResult = adaptLegacySnapshot(identicalDuplicateSnapshot);
assert.equal(identicalDuplicateResult.sourceManifest.stk.count, 1);
assert.deepEqual(identicalDuplicateResult.sourceManifest.stk.ids, ['mat-1']);
assert.equal(identicalDuplicateResult.managerFinance.legacyInventoryRecords.length, 1);
assert.equal(identicalDuplicateResult.managerFinance.inventory.length, 2);
assert.deepEqual(JSON.stringify(identicalDuplicateSnapshot), identicalDuplicateOriginal);
assert.equal(identicalDuplicateResult.managerFinance.purchases[0].lines[0].mid, 'mat-1');
assert.equal(identicalDuplicateResult.managerFinance.saleCosts[0].lines[0].mid, 'mat-1');

const identicalGroup = { id: 'grp-1', name: 'بالمن' };
const duplicateGroupResult = adaptLegacySnapshot({
  ...snapshot,
  stkg: [identicalGroup, JSON.parse(JSON.stringify(identicalGroup))]
});
assert.deepEqual(duplicateGroupResult.employee.collections.stkg, [{ id: 'grp-1', name: 'بالمن' }]);
assert.equal(duplicateGroupResult.sourceManifest.stkg.count, 1);
const reorderedGroupDuplicate = {
  ...snapshot,
  stkg: [
    { id: 'grp-order', name: 'بالمن', details: { color: 'blue', width: 2 } },
    { details: { width: 2, color: 'blue' }, name: 'بالمن', id: 'grp-order' }
  ]
};
const reorderedGroupResult = adaptLegacySnapshot(reorderedGroupDuplicate);
assert.equal(reorderedGroupResult.sourceManifest.stkg.count, 1);
assert.throws(() => adaptLegacySnapshot({
  ...snapshot,
  stkg: [identicalGroup, { id: 'grp-1', name: 'مجموعة مختلفة' }]
}), /DUPLICATE_RECORD_ID:stkg:grp-1:0:1:same=0/);
assert.throws(() => adaptLegacySnapshot({
  ...snapshot,
  stkg: [identicalGroup, { id: 'grp-1', name: 'مجموعة مختلفة' }]
}), /DUPLICATE_RECORD_ID:stkg:grp-1:0:1/);

assert.throws(() => adaptLegacySnapshot({ ...snapshot, jobs: { 'job-key': { id: 'different-id' } } }), /JOB_KEY_ID_MISMATCH/);
assert.throws(() => adaptLegacySnapshot({ ...snapshot, mov: [{ id: 'bad-mov', mid: 'missing', rid: 'x', t: 'in', q: 1 }] }), /MOVEMENT_ROLL_NOT_FOUND/);
assert.throws(() => adaptLegacySnapshot({ ...snapshot, sal: [{ id: 'bad-sale', lines: [{ q: 1, p: 2 }] }] }), /INVALID_HISTORICAL_LINE_COST/);
console.log('legacy snapshot adapter tests passed');
