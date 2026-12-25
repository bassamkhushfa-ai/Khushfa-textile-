'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeKappPayloadFromStoreSnapshot } =
  require('../js/employee-kapp-store-snapshot-adapter');

function row(id, data) { return { id, data: { id, ...data } }; }
function fixture() {
  return {
    mode: 'employee-store-snapshot',
    collections: {
      jobs: { 'job-1': { id: 'job-1', name: 'Job' } },
      fabs: [row('fab-1', { cust: 'Customer' })],
      fabItems: [{ parentId: 'fab-1', rows: [
        { id: 'fab-item-1', data: { name: 'Velvet', num: '2', meters: '7' } }
      ] }],
      cats: [row('cat-1', { name: 'Catalog' })],
      whs: [row('wh-1', { fid: 'folder-1', name: 'Fabric', num: '01', m: '10' })],
      whf: [row('folder-1', { name: 'Warehouse' })],
      inv: [row('inv-1', { gid: 'invg-1', name: 'Catalog item', m: '10' })],
      invg: [row('invg-1', { name: 'Catalog group' })],
      stkg: [row('stock-group-1', { name: 'بالمن' })],
      inventory: [row('material-1', { gid: 'stock-group-1', name: 'بالمن 1', ws: '12', rt: '15' })],
      rolls: [{ parentId: 'material-1', rows: [
        { id: 'roll-1', data: { id: 'roll-1', name: 'Roll 1', open: '10', warehouse: '2' } }
      ] }],
      movements: [row('movement-1', { mid: 'material-1', t: 'out', q: '1' })],
      sales: [row('sale-1', { no: 'S-1', ts: 1, cust: 'Customer' })],
      lines: [{ parentId: 'sale-1', rows: [
        { id: 'line-1', data: { name: 'بالمن 1', q: '2', p: '18' } }
      ] }],
      priceEdits: [{ parentId: 'sale-1', rows: [
        { id: 'edit-1', data: { lineIndex: 0, oldPrice: '16', newPrice: '18', at: 2 } }
      ] }],
      customerAccounts: [row('customer-1', { customerKey: 'key-1', name: 'Customer' })]
    }
  };
}

test('rebuilds the full KAPP employee payload from isolated store views', () => {
  const payload = createEmployeeKappPayloadFromStoreSnapshot(fixture());
  assert.equal(payload.jobs['job-1'].name, 'Job');
  assert.equal(payload.fabs['fab-1'].items[0].name, 'Velvet');
  assert.equal(payload.stkg['stock-group-1'].name, 'بالمن');
  assert.equal(payload.stk['material-1'].rolls[0].warehouse, '2');
  assert.equal(payload.sal['sale-1'].lines[0].p, '18');
  assert.equal(payload.sal['sale-1'].paid, undefined,
    'legacy KAPP payload must not reconstruct employee payment amounts');
  assert.equal(payload.sal['sale-1'].priceEdits[0].newPrice, '18');
  assert.deepEqual(payload.pur, {});
  assert.deepEqual(payload.open, {});
  assert.equal(JSON.stringify(payload).includes('buy'), false);
  assert.equal(JSON.stringify(payload).includes('profit'), false);
});

test('rejects orphaned nested records instead of silently dropping them', () => {
  const bad = fixture();
  bad.collections.rolls[0].parentId = 'missing-material';
  assert.throws(() => createEmployeeKappPayloadFromStoreSnapshot(bad),
    /EMPLOYEE_STORE_SNAPSHOT_ORPHAN_NESTED:rolls:missing-material/);
});

test('rejects incomplete snapshots and financial fields', () => {
  assert.throws(() => createEmployeeKappPayloadFromStoreSnapshot({}),
    /EMPLOYEE_STORE_SNAPSHOT_REQUIRED/);
  const bad = fixture();
  bad.collections.inventory[0].data.buy = '5';
  assert.throws(() => createEmployeeKappPayloadFromStoreSnapshot(bad),
    /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
});
