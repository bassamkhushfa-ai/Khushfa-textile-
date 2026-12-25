'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeStoreSyncCoordinator } = require('../js/employee-store-sync-coordinator');

const base = {
  uid: 'uid-1', storeId: 'store-1', role: 'manager',
  emailVerified: true, membershipActive: true
};

test('manager coordinator adapts and publishes only a store-scoped plan', async () => {
  const calls = [];
  const coordinator = createEmployeeStoreSyncCoordinator({
    session: base,
    adaptSnapshot: snapshot => ({ safe: snapshot.value }),
    buildPublicationPlan: (adapted, storeId) => ({
      mode: 'employee-view-publication-plan', executed: false, storeId,
      adapted, publications: []
    }),
    publisher: { publish: async plan => { calls.push(plan); return { published: true }; } }
  });
  const result = await coordinator.publishSnapshot({ value: 7 });
  assert.equal(result.published, true);
  assert.equal(calls[0].storeId, 'store-1');
  assert.equal(calls[0].adapted.safe, 7);
});

test('employee coordinator loads only approved view collections and nested documents', async () => {
  const calls = [];
  const rows = {
    jobs: [{ id: 'job-1', data: { id: 'job-1', head: { name: 'Customer' }, rooms: [] } }],
    cats: [], whf: [], whs: [], invg: [], inv: [], stkg: [{ id: 'sg1', data: { id: 'sg1', name: 'بالمن' } }], fabs: [{ id: 'f1', data: { id: 'f1', cust: 'Customer' } }],
    sales: [{ id: 's1', data: { id: 's1' } }],
    inventory: [{ id: 'i1', data: { id: 'i1', name: 'Fabric', rolls: [] } }],
    movements: [],
    customerAccounts: [{ id: 'c1', data: { id: 'c1', customerKey: 'customer-1', name: 'Customer' } }],
    lines: [{ id: 'l1', data: { name: 'Fabric' } }],
    priceEdits: [],
    rolls: [{ id: 'r1', data: { id: 'r1' } }],
    fabItems: [{ id: 'item-1', data: { name: 'Velvet', num: '2', meters: '7' } }]
  };
  const coordinator = createEmployeeStoreSyncCoordinator({
    session: { ...base, role: 'employee' },
    reader: {
      list: async (kind, parentId) => {
        calls.push([kind, parentId || null]);
        return parentId ? rows[kind] : rows[kind];
      },
      get: async () => null
    }
  });
  const snapshot = await coordinator.loadEmployeeSnapshot();
  assert.equal(snapshot.mode, 'employee-store-snapshot');
  assert.equal(snapshot.storeId, 'store-1');
  assert.deepEqual(snapshot.collections.jobs, { 'job-1': rows.jobs[0].data });
  assert.deepEqual(snapshot.collections.sales, rows.sales);
  assert.deepEqual(snapshot.collections.cats, []);
  assert.deepEqual(snapshot.collections.whs, []);
  assert.deepEqual(snapshot.collections.inv, []);
  assert.deepEqual(snapshot.collections.stkg, rows.stkg);
  assert.deepEqual(snapshot.collections.fabs, rows.fabs);
  assert.deepEqual(snapshot.collections.fabItems, [{ parentId: 'f1', rows: rows.fabItems }]);
  assert.ok(calls.some(([kind]) => kind === 'stkg'));
  assert.ok(calls.some(([kind]) => kind === 'fabs'));
  assert.deepEqual(snapshot.collections.lines, [{ parentId: 's1', rows: rows.lines }]);
  assert.deepEqual(snapshot.collections.rolls, [{ parentId: 'i1', rows: rows.rolls }]);
  assert.equal(snapshot.kappPayload.jobs['job-1'].id, 'job-1');
  assert.equal(snapshot.kappPayload.stk.i1.name, 'Fabric');
  assert.equal(snapshot.kappPayload.sal.c1.cust, 'Customer');
  assert.deepEqual(snapshot.kappPayload.pur, {});
  assert.deepEqual(snapshot.kappPayload.open, {});
  assert.ok(calls.some(([kind]) => kind === 'customerAccounts'));
  assert.ok(!calls.some(([kind]) => ['purchases', 'privateFinanceSales'].includes(kind)));
});

test('coordinator rejects unverified, inactive, or invalid sessions', () => {
  for (const patch of [
    { emailVerified: false }, { membershipActive: false }, { role: 'owner' },
    { storeId: '' }, { uid: '' }
  ]) {
    assert.throws(() => createEmployeeStoreSyncCoordinator({
      session: { ...base, ...patch }, publisher: {}, reader: {}
    }), /STORE_SYNC_SESSION_INVALID/);
  }
});

test('manager coordinator rejects a plan for another store', async () => {
  const coordinator = createEmployeeStoreSyncCoordinator({
    session: base,
    adaptSnapshot: value => value,
    buildPublicationPlan: () => ({
      mode: 'employee-view-publication-plan', executed: false,
      storeId: 'other-store', publications: []
    }),
    publisher: { publish: async () => assert.fail('must not publish') }
  });
  await assert.rejects(coordinator.publishSnapshot({}), /STORE_SYNC_PUBLICATION_PLAN_INVALID/);
});
