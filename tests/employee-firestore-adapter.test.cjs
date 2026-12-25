'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeFirestoreAdapter } = require('../js/employee-firestore-adapter');
const { createEmployeeStoreWritePlan } = require('../js/employee-store-write-plan');

const session = {
  uid: 'employee-uid', email: 'staff@example.com',
  storeId: 'manager-uid', role: 'employee',
  membershipActive: true, emailVerified: true
};

function harness(overrides = {}) {
  const calls = [];
  const auth = { currentUser: {
    uid: session.uid, email: session.email, emailVerified: true
  }};
  const membership = {
    uid: session.uid, email: session.email, role: 'employee', active: true
  };
  const sdk = {
    doc: (...parts) => ({ path: parts.slice(1).join('/') }),
    getDoc: async ref => {
      calls.push(['getDoc', ref.path]);
      if (overrides.missingMembership) return { exists: () => false };
      return { exists: () => true, data: () => overrides.membership || membership };
    },
    writeBatch: () => {
      const writes = [];
      return {
        set: (ref, data) => writes.push({ path: ref.path, data }),
        commit: async () => {
          calls.push(['commit', writes]);
          if (overrides.commitError) throw new Error('RULES_DENIED');
        }
      };
    }
  };
  if (overrides.auth) auth.currentUser = overrides.auth;
  const adapter = createEmployeeFirestoreAdapter({
    db: { mocked: true }, auth, sdk, session
  });
  return { adapter, calls };
}

function validPlan() {
  return createEmployeeStoreWritePlan(session, {
    mode: 'employee-store-document-projection',
    storeId: session.storeId,
    readOnly: true,
    writesPerformed: 0,
    documents: [
      { path: 'stores/manager-uid/sales/s-1', data: { id: 's-1', no: 'S-1', ts: 1 } },
      { path: 'stores/manager-uid/sales/s-1/priceEdits/e-1',
        data: { lineIndex: 0, oldPrice: 8, newPrice: 10, at: 2 } }
    ]
  });
}

test('verifies active membership and atomically commits a scoped employee write plan', async () => {
  const { adapter, calls } = harness();
  const result = await adapter.commitWritePlan(validPlan());
  assert.deepEqual(result, { committed: true, storeId: 'manager-uid', writeCount: 2 });
  assert.equal(calls[0][0], 'getDoc');
  assert.equal(calls[1][0], 'commit');
  assert.equal(calls[1][1].length, 2);
});

test('rejects mismatched, unverified and wrong-email auth identities before writes', async () => {
  for (const auth of [
    { uid: 'someone-else', email: session.email, emailVerified: true },
    { uid: session.uid, email: session.email, emailVerified: false },
    { uid: session.uid, email: 'other@example.com', emailVerified: true }
  ]) {
    const { adapter, calls } = harness({ auth });
    await assert.rejects(adapter.commitWritePlan(validPlan()), /AUTH_SESSION_MISMATCH|AUTH_EMAIL_UNVERIFIED|AUTH_EMAIL_MISMATCH/);
    assert.equal(calls.some(x => x[0] === 'commit'), false);
  }
});

test('rejects missing, inactive or non-employee membership before writes', async () => {
  for (const overrides of [
    { missingMembership: true },
    { membership: { ...session, active: false, role: 'employee' } },
    { membership: { ...session, active: true, role: 'manager' } }
  ]) {
    const { adapter, calls } = harness(overrides);
    await assert.rejects(adapter.commitWritePlan(validPlan()), /MEMBERSHIP_NOT_FOUND|MEMBERSHIP_NOT_ACTIVE_EMPLOYEE/);
    assert.equal(calls.some(x => x[0] === 'commit'), false);
  }
});

test('revalidates paths and exact schemas instead of trusting caller-supplied plans', async () => {
  const { adapter, calls } = harness();
  const forged = {
    mode: 'employee-store-write-plan', storeId: session.storeId,
    executed: false, writes: [{
      operation: 'set',
      path: 'stores/manager-uid/sales/s-1',
      data: { id: 's-1', no: 'S-1', ts: 1, buy: 4 }
    }]
  };
  await assert.rejects(adapter.commitWritePlan(forged), /EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN/);
  assert.equal(calls.some(x => x[0] === 'commit'), false);
});

test('propagates Firestore rule rejection and reports no false success', async () => {
  const { adapter } = harness({ commitError: true });
  await assert.rejects(adapter.commitWritePlan(validPlan()), /RULES_DENIED/);
});

test('refuses construction for manager sessions', () => {
  assert.throws(() => createEmployeeFirestoreAdapter({
    db: {}, auth: {}, sdk: { doc() {}, getDoc() {}, writeBatch() {} },
    session: { ...session, role: 'manager' }
  }), /EMPLOYEE_ADAPTER_ROLE_REQUIRED/);
});
