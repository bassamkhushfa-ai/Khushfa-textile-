'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeViewPublisher } = require('../js/employee-view-publisher');
const { createEmployeeViewPublicationPlan } = require('../js/employee-view-publication-plan');

const session = {
  uid: 'manager-uid', email: 'manager@example.com',
  storeId: 'manager-uid', role: 'manager'
};
const user = { uid: session.uid, email: session.email, emailVerified: true };
const membership = { uid: session.uid, email: session.email, role: 'manager', active: true };

function fixture() {
  return { employee: { collections: {
    fabs: [], cats: [], whf: [], whs: [], invg: [], inv: [], stkg: [{ id: 'sg-1', name: 'بالمن' }],
    jobs: { 'job-1': { id: 'job-1', head: { name: 'Customer', deposit: 40 }, rooms: [{ name: 'Room', price: 10, wins: [{ w: 100, buy: 5 }] }] } },
    sal: [{ id: 's-1', no: 'S-1', ts: 1, lines: [{ name: 'Fabric', q: 2, p: 6 }],
      priceEdits: [{ lineIndex: 0, oldPrice: 5, newPrice: 6, at: 2 }] }],
    stk: [{ id: 'm-1', name: 'Material', rolls: [{ id: 'r-1', name: 'Roll' }] }],
    mov: [{ id: 'mv-1', mid: 'm-1', t: 'out', q: 2 }],
    customerAccounts: [{ id: 'c-1', customerKey: 'key-1', name: 'Customer' }]
  }}};
}

function harness(options = {}) {
  const calls = [];
  const auth = { currentUser: options.user === undefined ? user : options.user };
  const sdk = {
    doc: (...parts) => ({ path: parts.slice(1).join('/') }),
    getDoc: async ref => {
      calls.push(['getDoc', ref.path]);
      if (ref.path === 'stores/' + session.storeId + '/members/' + session.uid) {
        return options.noMembership ? { exists: () => false } : {
          exists: () => true, data: () => options.membership || membership
        };
      }
      return { exists: () => false };
    },
    writeBatch: () => {
      const writes = [];
      return {
        set: (ref, data) => writes.push({ path: ref.path, data }),
        commit: async () => { calls.push(['commit', writes]); }
      };
    }
  };
  return {
    calls,
    publisher: createEmployeeViewPublisher({ db: {}, auth, sdk, session: options.session || session })
  };
}

test('manager publishes validated employee view docs in one batch', async () => {
  const { publisher, calls } = harness();
  const plan = createEmployeeViewPublicationPlan(fixture(), session.storeId);
  const result = await publisher.publish(plan);
  assert.deepEqual(result, { published: true, storeId: session.storeId, writeCount: 9, skippedExistingCount: 0 });
  const commit = calls.find(x => x[0] === 'commit');
  assert.equal(commit[1].length, 9);
  assert.ok(commit[1].every(x => x.path.includes('/employeeViews/')));
});

test('rejects employee sessions, inactive membership and mismatched auth', async () => {
  assert.throws(() => createEmployeeViewPublisher({
    db: {}, auth: {}, sdk: { doc(){}, getDoc(){}, writeBatch(){} },
    session: { ...session, role: 'employee' }
  }), /EMPLOYEE_VIEW_PUBLISHER_MANAGER_REQUIRED/);
  const inactive = harness({ membership: { ...membership, active: false } });
  await assert.rejects(inactive.publisher.publish(
    createEmployeeViewPublicationPlan(fixture(), session.storeId)
  ), /MEMBERSHIP_NOT_ACTIVE_MANAGER/);
  assert.equal(inactive.calls.some(x => x[0] === 'commit'), false);
  const mismatch = harness({ user: { ...user, uid: 'other' } });
  await assert.rejects(mismatch.publisher.publish(
    createEmployeeViewPublicationPlan(fixture(), session.storeId)
  ), /AUTH_SESSION_MISMATCH/);
});

test('publishes for the verified UID-scoped legacy manager without an explicit membership document', async () => {
  const legacySession = { ...session, legacyManager: true };
  const { publisher, calls } = harness({ noMembership: true, session: legacySession });
  const plan = createEmployeeViewPublicationPlan(fixture(), legacySession.storeId);
  const result = await publisher.publish(plan);
  assert.equal(result.published, true);
  assert.equal(result.storeId, legacySession.storeId);
  assert.equal(calls.some(x => x[0] === 'getDoc' &&
    x[1] === 'stores/' + legacySession.storeId + '/members/' + legacySession.uid), false);
  assert.equal(calls.some(x => x[0] === 'commit'), true);
});

test('rejects forged financial fields, unknown paths and wrong price-history operation', async () => {
  const { publisher, calls } = harness();
  const valid = createEmployeeViewPublicationPlan(fixture(), session.storeId);
  const forged = {
    ...valid,
    publications: valid.publications.map(x => x.path.endsWith('/items/s-1')
      ? { ...x, data: { ...x.data, profit: 100 } } : x)
  };
  await assert.rejects(publisher.publish(forged), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
  const wrongOperation = {
    ...valid,
    publications: valid.publications.map(x => x.path.includes('/priceEdits/')
      ? { ...x, operation: 'set' } : x)
  };
  await assert.rejects(publisher.publish(wrongOperation), /EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID/);
  const unknown = {
    ...valid,
    publications: [...valid.publications, {
      operation: 'set', path: 'stores/manager-uid/employeeViews/purchases/items/p-1',
      data: { id: 'p-1' }
    }]
  };
  await assert.rejects(publisher.publish(unknown), /EMPLOYEE_VIEW_PUBLICATION_PATH_NOT_APPROVED/);
  assert.equal(calls.some(x => x[0] === 'commit'), false);
});

test('rejects wrong store scope and duplicate paths', async () => {
  const { publisher } = harness();
  const valid = createEmployeeViewPublicationPlan(fixture(), session.storeId);
  await assert.rejects(publisher.publish({ ...valid, storeId: 'another-store' }),
    /EMPLOYEE_VIEW_PUBLICATION_PLAN_INVALID/);
  const duplicate = { ...valid, publications: [...valid.publications, valid.publications[0]] };
  await assert.rejects(publisher.publish(duplicate), /DUPLICATE_EMPLOYEE_VIEW_PUBLICATION_PATH/);
});
