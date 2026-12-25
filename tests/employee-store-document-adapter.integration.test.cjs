'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { LEGACY_COLLECTIONS, adaptLegacySnapshot } = require('../js/legacy-snapshot-adapter');
const { buildEmployeeStoreDocuments } = require('../js/employee-store-document-adapter');

test('legacy snapshot projection maps end-to-end to the exact shared-store document layout', () => {
  const snapshot = Object.fromEntries(LEGACY_COLLECTIONS.map(name => [name, []]));
  snapshot.cats = [{ id: 'cat-1', name: 'Каталог', cust: 'زبون' }];
  snapshot.whf = [{ id: 'folder-1', name: 'المستودع' }];
  snapshot.whs = [{ id: 'warehouse-fabric-1', fid: 'folder-1', name: 'قماش', num: '01', m: '10' }];
  snapshot.invg = [{ id: 'group-1', name: 'بالمن' }];
  snapshot.inv = [{ id: 'item-1', gid: 'group-1', name: 'بالمن 1', m: '10' }];
  snapshot.stkg = [{ id: 'stock-group-1', name: 'بالمن' }];
  snapshot.stk = [{
    id: 'material-1', gid: 'group-1', name: 'بالمن 1', buy: '5',
    open: '10', ws: '10', rt: '12',
    rolls: [{ id: 'roll-1', name: 'لفة 1', open: '10', warehouse: '1', buy: '5' }]
  }];
  snapshot.fabs = [{ id: 501, cust: 'زبون أقمشة', phone: '555', date: '2026-12-25', inv: '900', paid: '400', disc: '50', items: [{ name: 'مخمل', num: '2', meters: '7', price: '30' }] }];
  snapshot.sal = [
    {
      id: 'sale-1', no: 'S-1', ts: 100, cust: 'زبون', currency: 'USD', paid: '5',
      lines: [{ mid: 'material-1', rid: 'roll-1', name: 'بالمن 1', q: '1', p: '12', c: '5' }],
      priceEdits: [{ lineIndex: 0, item: 'بالمن 1', oldPrice: '10', newPrice: '12', at: 101 }]
    },
    { id: 'customer-1', type: 'customerAccount', customerKey: 'customer-key', cust: 'زبون' }
  ];

  const adapted = adaptLegacySnapshot(snapshot);
  const output = buildEmployeeStoreDocuments(adapted, 'manager-uid');
  const byPath = Object.fromEntries(output.documents.map(item => [item.path, item.data]));

  assert.deepEqual(byPath['stores/manager-uid/cats/cat-1'], { id: 'cat-1', name: 'Каталог', cust: 'زبون' });
  assert.deepEqual(byPath['stores/manager-uid/whf/folder-1'], { id: 'folder-1', name: 'المستودع' });
  assert.deepEqual(byPath['stores/manager-uid/whs/warehouse-fabric-1'], { id: 'warehouse-fabric-1', fid: 'folder-1', name: 'قماش', num: '01', m: '10' });
  assert.deepEqual(byPath['stores/manager-uid/invg/group-1'], { id: 'group-1', name: 'بالمن' });
  assert.deepEqual(byPath['stores/manager-uid/inv/item-1'], { id: 'item-1', gid: 'group-1', name: 'بالمن 1', m: '10' });
  assert.ok(byPath['stores/manager-uid/fabs/501']);
  assert.deepEqual(byPath['stores/manager-uid/fabs/501'], { id: '501', cust: 'زبون أقمشة', phone: '555', date: '2026-12-25' });
  assert.deepEqual(byPath['stores/manager-uid/fabs/501/items/item-000000'], { name: 'مخمل', num: '2', meters: '7' });
  assert.ok(byPath['stores/manager-uid/sales/sale-1']);
  assert.equal(byPath['stores/manager-uid/sales/sale-1'].paid, undefined);
  assert.deepEqual(byPath['stores/manager-uid/sales/sale-1/lines/line-000000'], {
    mid: 'material-1', rid: 'roll-1', name: 'بالمن 1', q: '1', p: '12'
  });
  assert.deepEqual(byPath['stores/manager-uid/sales/sale-1/priceEdits/edit-000000'], {
    lineIndex: 0, item: 'بالمن 1', oldPrice: '10', newPrice: '12', at: 101
  });
  assert.deepEqual(byPath['stores/manager-uid/stkg/stock-group-1'], { id: 'stock-group-1', name: 'بالمن' });
  assert.ok(byPath['stores/manager-uid/inventory/material-1']);
  assert.ok(byPath['stores/manager-uid/inventory/material-1/rolls/roll-1']);
  assert.deepEqual(byPath['stores/manager-uid/customerAccounts/customer-1'], {
    id: 'customer-1', customerKey: 'customer-key', name: 'زبون'
  });
  assert.equal(output.documents.some(item => JSON.stringify(item.data).includes('buy')), false);
  assert.equal(output.documents.some(item => JSON.stringify(item.data).includes('"c"')), false);
});
