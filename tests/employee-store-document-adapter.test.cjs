'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildEmployeeStoreDocuments } = require('../js/employee-store-document-adapter');

function fixture() {
  return {
    employee: {
      collections: {
        fabs: [], cats: [], whf: [], whs: [], invg: [], inv: [], stkg: [],
        jobs: { 'job-1': { id: 'job-1', head: { name: 'Customer', deposit: 30 }, rooms: [{ name: 'Room', price: 99, wins: [{ w: 100, buy: 4, photos: ['x'] }] }] } },
        sal: [{
          id: 'sale-1', no: 'S-1', ts: 100, cust: 'Customer',
          currency: 'USD',
          lines: [{ mid: 'mat-1', rid: 'roll-1', name: 'Fabric', q: 2, p: 10 }],
          priceEdits: [{ lineIndex: 0, item: 'Fabric', oldPrice: 8, newPrice: 10, at: 101 }]
        }],
        stk: [{
          id: 'mat-1', gid: 'group-1', name: 'Fabric', open: 20, ws: 10,
          rolls: [{ id: 'roll-1', name: 'Roll A', open: 20, warehouse: 1 }]
        }],
        mov: [{ id: 'move-1', mid: 'mat-1', rid: 'roll-1', t: 'out', q: 2, ts: 102 }],
        customerAccounts: [{
          id: 'customer-1', customerKey: 'customer-key', name: 'Customer', phone: '099000'
        }]
      }
    }
  };
}

test('maps approved employee projections into flat Firestore documents and subcollections', () => {
  const result = buildEmployeeStoreDocuments(fixture(), 'manager-uid');
  const byPath = Object.fromEntries(result.documents.map(item => [item.path, item.data]));

  assert.equal(result.readOnly, true);
  const jobDoc = byPath['stores/manager-uid/jobs/job-1'];
  assert.equal(jobDoc.id, 'job-1');
  assert.equal(JSON.parse(jobDoc.payload).head.deposit, undefined);
  assert.equal(JSON.parse(jobDoc.payload).rooms[0].wins[0].buy, undefined);
  assert.equal(result.writesPerformed, 0);
  assert.deepEqual(byPath['stores/manager-uid/sales/sale-1'], {
    id: 'sale-1', no: 'S-1', ts: 100, cust: 'Customer', currency: 'USD'
  });
  assert.deepEqual(byPath['stores/manager-uid/sales/sale-1/lines/line-000000'], {
    mid: 'mat-1', rid: 'roll-1', name: 'Fabric', q: 2, p: 10
  });
  assert.deepEqual(byPath['stores/manager-uid/sales/sale-1/priceEdits/edit-000000'], {
    lineIndex: 0, item: 'Fabric', oldPrice: 8, newPrice: 10, at: 101
  });
  assert.deepEqual(byPath['stores/manager-uid/inventory/mat-1'], {
    id: 'mat-1', gid: 'group-1', name: 'Fabric', open: 20, ws: 10
  });
  assert.deepEqual(byPath['stores/manager-uid/inventory/mat-1/rolls/roll-1'], {
    id: 'roll-1', name: 'Roll A', open: 20, warehouse: 1
  });
  assert.equal(byPath['stores/manager-uid/movements/move-1'].t, 'out');
  assert.equal(byPath['stores/manager-uid/customerAccounts/customer-1'].name, 'Customer');
  assert.equal(result.documents.some(x => JSON.stringify(x.data).includes('buy')), false);
});

test('rejects unknown, nested and financial fields instead of forwarding them', () => {
  const badSale = fixture();
  badSale.employee.collections.sal[0].secretMargin = 99;
  assert.throws(() => buildEmployeeStoreDocuments(badSale, 'manager-uid'),
    /SALE_HEADER:UNKNOWN_FIELD:secretMargin/);

  const badLine = fixture();
  badLine.employee.collections.sal[0].lines[0].c = 4;
  assert.throws(() => buildEmployeeStoreDocuments(badLine, 'manager-uid'),
    /SALE_LINE:UNKNOWN_FIELD:c/);

  const badRoll = fixture();
  badRoll.employee.collections.stk[0].rolls[0].buy = 4;
  assert.throws(() => buildEmployeeStoreDocuments(badRoll, 'manager-uid'),
    /INVENTORY_ROLL:UNKNOWN_FIELD:buy/);
});

test('rejects invalid IDs, malformed arrays and duplicate document paths', () => {
  assert.throws(() => buildEmployeeStoreDocuments(fixture(), 'bad/store'),
    /STORE_ID_REQUIRED/);

  const badRoll = fixture();
  badRoll.employee.collections.stk[0].rolls[0].id = 'bad/roll';
  assert.throws(() => buildEmployeeStoreDocuments(badRoll, 'manager-uid'),
    /ROLL_ID_REQUIRED/);

  const badMovement = fixture();
  badMovement.employee.collections.mov[0].t = 'purchase';
  assert.throws(() => buildEmployeeStoreDocuments(badMovement, 'manager-uid'),
    /MOVEMENT_TYPE_INVALID/);

  const duplicate = fixture();
  duplicate.employee.collections.mov.push({ ...duplicate.employee.collections.mov[0] });
  assert.throws(() => buildEmployeeStoreDocuments(duplicate, 'manager-uid'),
    /DUPLICATE_EMPLOYEE_DOCUMENT_PATH/);
});

test('rejects payment fields in an already-projected employee sale header', () => {
  const snapshot = fixture();
  snapshot.employee.collections.sal[0].paid = 5;
  assert.throws(() => buildEmployeeStoreDocuments(snapshot, 'manager-uid'),
    /SALE_HEADER:UNKNOWN_FIELD:paid/);
});

test('does not mutate the supplied employee snapshot', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  buildEmployeeStoreDocuments(input, 'manager-uid');
  assert.equal(JSON.stringify(input), before);
});
