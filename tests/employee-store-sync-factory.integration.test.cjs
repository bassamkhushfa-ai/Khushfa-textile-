'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeStoreSync } = require('../js/employee-store-sync-factory');
const { createEmployeeViewPublicationPlan } = require('../js/employee-view-publication-plan');

function memoryFirestore(seed) {
  const docs = new Map(Object.entries(seed || {}));
  const pathOf = parts => parts.join('/');
  const sdk = {
    doc(_db, ...parts) { return { path: pathOf(parts) }; },
    collection(_db, ...parts) { return { path: pathOf(parts) }; },
    async getDoc(ref) {
      const value = docs.get(ref.path);
      return { exists: () => value !== undefined, data: () => value };
    },
    async getDocs(ref) {
      const prefix = ref.path + '/';
      const rows = [];
      for (const [path, data] of docs) {
        if (!path.startsWith(prefix)) continue;
        const tail = path.slice(prefix.length);
        if (!tail || tail.includes('/')) continue;
        rows.push({ id: tail, data: () => data });
      }
      return { forEach(fn) { rows.forEach(fn); } };
    },
    writeBatch() {
      const writes = [];
      return {
        set(ref, data) { writes.push([ref.path, data]); },
        async commit() { writes.forEach(([path, data]) => docs.set(path, data)); }
      };
    }
  };
  return { db: {}, sdk, docs };
}

const manager = {
  uid: 'manager-uid', email: 'manager@example.com', storeId: 'manager-uid',
  role: 'manager', emailVerified: true, membershipActive: true
};
const employee = {
  uid: 'employee-uid', email: 'employee@example.com', storeId: 'manager-uid',
  role: 'employee', emailVerified: true, membershipActive: true
};

test('manager publishes employee-safe views and employee reads them through the factory', async () => {
  const store = memoryFirestore({
    'stores/manager-uid/members/manager-uid': {
      uid: manager.uid, email: manager.email, role: 'manager', active: true
    },
    'stores/manager-uid/members/employee-uid': {
      uid: employee.uid, email: employee.email, role: 'employee', active: true
    }
  });
  const managerSync = createEmployeeStoreSync({
    session: manager,
    db: store.db,
    auth: { currentUser: { uid: manager.uid, email: manager.email, emailVerified: true } },
    sdk: store.sdk,
    adaptSnapshot: value => value,
    buildPublicationPlan: createEmployeeViewPublicationPlan
  });

  const adapted = { employee: { collections: {
    fabs: [], cats: [], whf: [], whs: [], invg: [], inv: [], stkg: [{ id: 'stock-group-1', name: 'بالمن' }],
    jobs: { 'job-1': { id: 'job-1', head: { name: 'Customer', deposit: 10 }, rooms: [{ name: 'Room', price: 99, wins: [{ w: 120, h: 220, buy: 4, photos: ['private'] }] }] } },
    sal: [{
      id: 'sale-1', no: '1', ts: 1700000000000,
      lines: [{ name: 'Fabric A', q: 2, p: 15 }],
      priceEdits: []
    }],
    stk: [{
      id: 'material-1', name: 'Fabric A',
      rolls: [{ id: 'roll-1', name: 'Roll 1', open: 20, warehouse: '1' }]
    }],
    mov: [],
    customerAccounts: []
  } } };
  const published = await managerSync.publishSnapshot(adapted);
  assert.equal(published.published, true);
  assert.ok(store.docs.has('stores/manager-uid/employeeViews/jobs/items/job-1'));
  assert.ok(store.docs.has('stores/manager-uid/employeeViews/sales/items/sale-1'));
  assert.ok(store.docs.has('stores/manager-uid/employeeViews/inventory/items/material-1'));
  assert.ok(store.docs.has('stores/manager-uid/employeeViews/stkg/items/stock-group-1'));

  store.docs.set('stores/manager-uid/sales/sale-1', {
    id: 'sale-1', no: '1', ts: 1700000000000, cust: 'Customer'
  });
  store.docs.set('stores/manager-uid/sales/sale-1/lines/line-000000', {
    mid: 'material-1', rid: 'roll-1', name: 'Fabric A', q: 2, p: 18
  });
  store.docs.set('stores/manager-uid/sales/sale-1/priceEdits/edit-000000', {
    lineIndex: 0, oldPrice: 15, newPrice: 18, at: 1700000000001
  });
  store.docs.set('stores/manager-uid/inventory/material-1', {
    id: 'material-1', name: 'Fabric A', open: 18
  });
  store.docs.set('stores/manager-uid/inventory/material-1/rolls/roll-1', {
    id: 'roll-1', name: 'Roll 1', open: 18
  });
  store.docs.set('stores/manager-uid/movements/move-1', {
    id: 'move-1', mid: 'material-1', rid: 'roll-1', t: 'out', q: 2
  });
  const managerSnapshot = await managerSync.mergeOperationalDocuments({
    sal: [{ id: 'sale-1', no: '1', paid: 6, lines: [
      { mid: 'material-1', rid: 'roll-1', name: 'Fabric A', q: 2, p: 15, c: 4 }
    ], priceEdits: [] }],
    stk: [{ id: 'material-1', name: 'Fabric A', buy: 5, rolls: [
      { id: 'roll-1', name: 'Roll 1', open: 20, buy: 5 }
    ] }],
    mov: []
  });
  assert.equal(managerSnapshot.sal[0].lines[0].p, 18);
  assert.equal(managerSnapshot.sal[0].lines[0].c, 4);
  assert.equal(managerSnapshot.sal[0].paid, 6);
  assert.equal(managerSnapshot.sal[0].priceEdits.length, 1);
  assert.equal(managerSnapshot.stk[0].buy, 5);
  assert.equal(managerSnapshot.stk[0].rolls[0].buy, 5);
  assert.equal(managerSnapshot.stk[0].rolls[0].open, 18);
  assert.equal(managerSnapshot.mov[0].id, 'move-1');

  const employeeSync = createEmployeeStoreSync({
    session: employee,
    db: store.db,
    auth: { currentUser: { uid: employee.uid, email: employee.email, emailVerified: true } },
    sdk: store.sdk
  });
  const snapshot = await employeeSync.loadEmployeeSnapshot();
  assert.equal(snapshot.collections.jobs['job-1'].head.name, 'Customer');
  assert.equal(snapshot.collections.jobs['job-1'].head.deposit, undefined);
  assert.equal(snapshot.collections.jobs['job-1'].rooms[0].wins[0].buy, undefined);
  assert.equal(snapshot.collections.sales.length, 1);
  assert.equal(snapshot.collections.sales[0].data.id, 'sale-1');
  assert.equal(snapshot.collections.lines[0].rows[0].data.name, 'Fabric A');
  assert.equal(snapshot.collections.stkg.length, 1);
  assert.equal(snapshot.collections.stkg[0].data.name, 'بالمن');
  assert.equal(snapshot.collections.inventory.length, 1);
  assert.equal(snapshot.collections.rolls[0].rows[0].data.id, 'roll-1');
  assert.equal(JSON.stringify(snapshot).includes('profit'), false);
  assert.equal(JSON.stringify(snapshot).includes('purchaseCost'), false);
});
