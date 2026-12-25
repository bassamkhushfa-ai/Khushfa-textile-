'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { LEGACY_COLLECTIONS, adaptLegacySnapshot } = require('../js/legacy-snapshot-adapter');
const { buildEmployeeStoreDocuments } = require('../js/employee-store-document-adapter');

test('legacy snapshot projection maps end-to-end to the exact shared-store document layout', () => {
  const snapshot = Object.fromEntries(LEGACY_COLLECTIONS.map(name => [name, []]));
  snapshot.stk = [{
    id: 'material-1', gid: 'group-1', name: 'بالمن 1', buy: '5',
    open: '10', ws: '10', rt: '12',
    rolls: [{ id: 'roll-1', name: 'لفة 1', open: '10', warehouse: '1', buy: '5' }]
  }];
  snapshot.sal = [
    {
      id: 'sale-1', no: 'S-1', ts: 100, cust: 'زبون', currency: 'USD',
      lines: [{ mid: 'material-1', rid: 'roll-1', name: 'بالمن 1', q: '1', p: '12', c: '5' }],
      priceEdits: [{ lineIndex: 0, item: 'بالمن 1', oldPrice: '10', newPrice: '12', at: 101 }]
    },
    { id: 'customer-1', type: 'customerAccount', customerKey: 'customer-key', cust: 'زبون' }
  ];

  const adapted = adaptLegacySnapshot(snapshot);
  const output = buildEmployeeStoreDocuments(adapted, 'manager-uid');
  const byPath = Object.fromEntries(output.documents.map(item => [item.path, item.data]));

  assert.ok(byPath['stores/manager-uid/sales/sale-1']);
  assert.deepEqual(byPath['stores/manager-uid/sales/sale-1/lines/line-000000'], {
    mid: 'material-1', rid: 'roll-1', name: 'بالمن 1', q: '1', p: '12'
  });
  assert.deepEqual(byPath['stores/manager-uid/sales/sale-1/priceEdits/edit-000000'], {
    lineIndex: 0, item: 'بالمن 1', oldPrice: '10', newPrice: '12', at: 101
  });
  assert.ok(byPath['stores/manager-uid/inventory/material-1']);
  assert.ok(byPath['stores/manager-uid/inventory/material-1/rolls/roll-1']);
  assert.deepEqual(byPath['stores/manager-uid/customerAccounts/customer-1'], {
    id: 'customer-1', customerKey: 'customer-key', name: 'زبون'
  });
  assert.equal(output.documents.some(item => JSON.stringify(item.data).includes('buy')), false);
  assert.equal(output.documents.some(item => JSON.stringify(item.data).includes('"c"')), false);
});
