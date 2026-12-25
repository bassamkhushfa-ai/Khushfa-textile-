'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeKappWriteProjection } = require('../js/employee-kapp-write-projection-adapter');

test('converts keyed employee KAPP sales, inventory and movements into scoped operational docs', () => {
  const projection = createEmployeeKappWriteProjection({
    sal: {
      customer1: { id:'customer1', type:'customerAccount', customerKey:'customer-key', cust:'Customer' },
      s1: { id:'s1', no:'1', ts:10, cust:'Customer', paid:0,
        lines:[{ name:'Fabric', q:2, p:12, mid:'m1', rid:'r1', c:4, buy:4 }],
        priceEdits:[{ lineIndex:0, oldPrice:10, newPrice:12, at:11 }] }
    },
    stk: {
      m1: { id:'m1', name:'Fabric', buy:4,
        rolls:[{ id:'r1', name:'Roll 1', open:20, warehouse:'1', buy:4 }] }
    },
    mov: { mv1: { id:'mv1', mid:'m1', rid:'r1', t:'out', q:2, ts:12 } }
  }, 'store-1');

  assert.equal(projection.mode, 'employee-store-document-projection');
  assert.equal(projection.storeId, 'store-1');
  assert.equal(projection.readOnly, true);
  assert.equal(projection.writesPerformed, 0);
  assert.deepEqual(projection.documents.map(x => x.path), [
    'stores/store-1/sales/s1',
    'stores/store-1/sales/s1/lines/line-000000',
    'stores/store-1/sales/s1/priceEdits/edit-000000',
    'stores/store-1/inventory/m1',
    'stores/store-1/inventory/m1/rolls/r1',
    'stores/store-1/movements/mv1'
  ]);
  assert.equal(Object.hasOwn(projection.documents[0].data, 'paid'), false);
  assert.equal(Object.hasOwn(projection.documents[3].data, 'buy'), false);
  assert.equal(Object.hasOwn(projection.documents[4].data, 'buy'), false);
  assert.equal(projection.documents[1].data.p, 12);
  assert.equal(Object.hasOwn(projection.documents[0].data, 'paid'), false);
  assert.equal(Object.hasOwn(projection.documents[1].data, 'c'), false);
  assert.equal(Object.hasOwn(projection.documents[1].data, 'buy'), false);
});

test('strips known private cost fields and rejects unapproved financial fields', () => {
  const projection = createEmployeeKappWriteProjection({
    sal:{ s1:{ id:'s1', no:'1', ts:1, paid:40, lines:[{ name:'Fabric', q:1, p:5, c:2, buy:2 }] } },
    stk:{}, mov:{}
  }, 'store-1');
  assert.equal(Object.hasOwn(projection.documents[0].data, 'paid'), false);
  assert.equal(Object.hasOwn(projection.documents[1].data, 'c'), false);
  assert.throws(() => createEmployeeKappWriteProjection({
    sal:{ s1:{ id:'s1', no:'1', ts:1, lines:[{ name:'Fabric', q:1, p:5, profit:3 }] } },
    stk:{}, mov:{}
  }, 'store-1'), /UNKNOWN_FIELD:profit/);
});

test('rejects invalid collection shapes', () => {
  assert.throws(() => createEmployeeKappWriteProjection({ sal:null, stk:{}, mov:{} }, 'store-1'),
    /COLLECTION_INVALID:sales/);
});
