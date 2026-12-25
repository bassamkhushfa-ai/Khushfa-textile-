'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeFirestoreReadAdapter } = require('../js/employee-firestore-read-adapter');

const session = {
  uid: 'employee-uid', email: 'staff@example.com',
  storeId: 'manager-uid', role: 'employee',
  membershipActive: true, emailVerified: true
};

function harness(options = {}) {
  const calls = [];
  const auth = { currentUser: options.auth || {
    uid: session.uid, email: session.email, emailVerified: true
  }};
  const membership = options.membership || {
    uid: session.uid, email: session.email, role: 'employee', active: true
  };
  const sdk = {
    doc: (...parts) => ({ path: parts.slice(1).join('/') }),
    collection: (...parts) => ({ path: parts.slice(1).join('/') }),
    getDoc: async ref => {
      calls.push(['getDoc', ref.path]);
      if (ref.path.endsWith('/members/employee-uid')) {
        return options.noMembership ? { exists: () => false } :
          { exists: () => true, data: () => membership };
      }
      return options.document ? {
        id: options.document.id, exists: () => true, data: () => options.document.data
      } : { exists: () => false };
    },
    getDocs: async ref => {
      calls.push(['getDocs', ref.path]);
      return { forEach: fn => (options.rows || []).forEach(row =>
        fn({ id: row.id, data: () => row.data })) };
    }
  };
  return {
    calls,
    adapter: createEmployeeFirestoreReadAdapter({ db: {}, auth, sdk, session })
  };
}

test('reads the five catalog view collections with strict allowlists', async () => {
  for (const [kind, data] of [
    ['cats', { id: 'c1', name: 'Catalog', cust: 'Customer' }],
    ['whf', { id: 'f1', name: 'Warehouse' }],
    ['whs', { id: 'w1', fid: 'f1', name: 'Fabric', num: '01', m: '10' }],
    ['invg', { id: 'g1', name: 'بالمن' }],
    ['inv', { id: 'i1', gid: 'g1', name: 'بالمن 1', m: '10' }],
    ['stkg', { id: 'sg1', name: 'بالمن' } ]
  ]) {
    const { adapter } = harness({ rows: [{ id: data.id, data }] });
    const rows = await adapter.list(kind);
    assert.equal(rows[0].id, data.id);
    assert.equal(rows[0].data.name, data.name);
  }
  const unsafe = harness({ rows: [
    { id: 'i1', data: { id: 'i1', gid: 'g1', name: 'Material', m: '10', buy: '5' } }
  ]});
  await assert.rejects(unsafe.adapter.list('inv'), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
});

test('reads sofa-fabric header and its price-free item subcollection', async () => {
  const parent = harness({ rows: [{ id: 'fab-1', data: { id: 'fab-1', cust: 'Customer' } }] });
  const headers = await parent.adapter.list('fabs');
  assert.equal(headers[0].data.cust, 'Customer');
  const nested = harness({ rows: [{ id: 'item-000000', data: { name: 'Velvet', num: '2', meters: '7' } }] });
  const items = await nested.adapter.list('fabItems', 'fab-1');
  assert.equal(items[0].data.name, 'Velvet');
  assert.ok(nested.calls[1][1].includes('employeeViews/fabs/items/fab-1/items'));
  const unsafe = harness({ rows: [{ id: 'item-000000', data: { name: 'Velvet', num: '2', meters: '7', price: '99' } }] });
  await assert.rejects(unsafe.adapter.list('fabItems', 'fab-1'), /EMPLOYEE_READ_SCHEMA_INVALID/);
});

test('reads only approved store-scoped employee collections and validates rows', async () => {
  const { adapter, calls } = harness({ rows: [
    { id: 'm-1', data: { id: 'm-1', name: 'Fabric' } }
  ]});
  const rows = await adapter.list('inventory');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].data.name, 'Fabric');
  assert.match(calls[1][1], /^stores\/manager-uid\/employeeViews\/inventory\/items$/);
});

test('rejects unknown collections and malformed or financial documents', async () => {
  const { adapter } = harness({ rows: [
    { id: 's-1', data: { id: 's-1', no: 'S1', ts: 1, profit: 50 } }
  ]});
  await assert.rejects(adapter.list('purchases'), /EMPLOYEE_READ_COLLECTION_NOT_APPROVED/);
  await assert.rejects(adapter.list('sales'), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
  const paidLeak = harness({ rows: [
    { id: 's-2', data: { id: 's-2', no: 'S2', ts: 2, paid: '50' } }
  ]});
  await assert.rejects(paidLeak.adapter.list('sales'), /EMPLOYEE_READ_SCHEMA_INVALID/);
  const nested = harness({ rows: [
    { id: 's-1', data: { id: 's-1', no: 'S1', ts: 1, note: { private: true } } }
  ]});
  await assert.rejects(nested.adapter.list('sales'), /EMPLOYEE_READ_SCHEMA_INVALID/);
});

test('rejects inactive membership and mismatched auth before querying', async () => {
  const inactive = harness({ membership: {
    uid: session.uid, email: session.email, role: 'employee', active: false
  }});
  await assert.rejects(inactive.adapter.list('sales'), /MEMBERSHIP_NOT_ACTIVE_EMPLOYEE/);
  assert.equal(inactive.calls.some(x => x[0] === 'getDocs'), false);
  const mismatch = harness({ auth: {
    uid: 'another-user', email: session.email, emailVerified: true
  }});
  await assert.rejects(mismatch.adapter.list('sales'), /AUTH_SESSION_MISMATCH/);
});

test('loads sanitized measurement jobs and rejects payloads containing private fields', async () => {
  const safeJob = { id: 'job-1', head: { name: 'Customer' }, rooms: [{ name: 'Living', wins: [{ w: 200 }] }], kind: 'curtain', saved: false, updated: 0 };
  const { adapter, calls } = harness({ rows: [
    { id: 'job-1', data: { id: 'job-1', payload: JSON.stringify(safeJob) } }
  ]});
  const rows = await adapter.list('jobs');
  assert.equal(rows[0].data.head.name, 'Customer');
  assert.equal(rows[0].data.rooms[0].wins[0].w, 200);
  assert.equal(calls[1][1], 'stores/manager-uid/employeeViews/jobs/items');
  const unsafe = harness({ rows: [
    { id: 'job-1', data: { id: 'job-1', payload: JSON.stringify({ ...safeJob, head: { name: 'Customer', deposit: 200 } }) } }
  ]});
  await assert.rejects(unsafe.adapter.list('jobs'), /EMPLOYEE_JOB_DOCUMENT_INVALID/);
});

test('reads customer identity only and validates document ids', async () => {
  const { adapter } = harness({ document: {
    id: 'c-1', data: { id: 'c-1', customerKey: 'key-1', name: 'Customer' }
  }});
  const row = await adapter.get('customerAccounts', 'c-1');
  assert.equal(row.data.name, 'Customer');
  const bad = harness({ document: {
    id: 'c-1', data: { id: 'other', customerKey: 'key-1', name: 'Customer' }
  }});
  await assert.rejects(bad.adapter.get('customerAccounts', 'c-1'), /EMPLOYEE_READ_DOCUMENT_ID_MISMATCH/);
});

test('refuses manager sessions and unsafe parent identifiers', async () => {
  assert.throws(() => createEmployeeFirestoreReadAdapter({
    db: {}, auth: {}, sdk: { doc(){}, getDoc(){}, collection(){}, getDocs(){} },
    session: { ...session, role: 'manager' }
  }), /EMPLOYEE_READ_ADAPTER_ROLE_REQUIRED/);
  const { adapter } = harness();
  await assert.rejects(adapter.list('lines', '../bad'), /EMPLOYEE_READ_PARENT_ID_INVALID/);
});
