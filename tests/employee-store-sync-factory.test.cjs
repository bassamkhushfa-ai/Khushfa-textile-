'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeStoreSync } = require('../js/employee-store-sync-factory');

const base = {
  uid: 'uid-1', email: 'user@example.com', storeId: 'store-1',
  emailVerified: true, membershipActive: true
};

test('factory builds a manager publisher coordinator without starting network activity', () => {
  let calls = 0;
  const sync = createEmployeeStoreSync({
    session: { ...base, uid: 'uid-1', storeId: 'uid-1', role: 'manager' },
    db: {},
    auth: { currentUser: { uid: base.uid, email: base.email, emailVerified: true } },
    sdk: {
      doc() { calls++; return {}; },
      getDoc() { calls++; return Promise.resolve({ exists: () => false }); },
      collection() { calls++; return {}; },
      getDocs() { calls++; return Promise.resolve({ forEach() {} }); },
      writeBatch() { calls++; return {}; }
    },
    adaptSnapshot: value => value,
    buildPublicationPlan: (value, storeId) => ({
      mode: 'employee-view-publication-plan', executed: false,
      storeId, publications: [], source: value
    })
  });
  assert.equal(sync.role, 'manager');
  assert.equal(typeof sync.publishSnapshot, 'function');
  assert.equal(typeof sync.mergeOperationalDocuments, 'function');
  assert.equal(calls, 0, 'construction must not access Firestore');
});

test('factory builds employee read coordinator without accessing Firestore at construction', () => {
  let calls = 0;
  const sync = createEmployeeStoreSync({
    session: { ...base, role: 'employee' },
    db: {},
    auth: { currentUser: { uid: base.uid, email: base.email, emailVerified: true } },
    sdk: {
      doc() { calls++; return {}; },
      getDoc() { calls++; return Promise.resolve({ exists: () => false }); },
      collection() { calls++; return {}; },
      getDocs() { calls++; return Promise.resolve({ forEach() {} }); }
    }
  });
  assert.equal(sync.role, 'employee');
  assert.equal(typeof sync.loadEmployeeSnapshot, 'function');
  assert.equal(calls, 0, 'construction must not access Firestore');
});

test('factory rejects sessions without the verified account email', () => {
  assert.throws(() => createEmployeeStoreSync({
    session: { uid: 'uid-1', storeId: 'store-1', role: 'employee',
      emailVerified: true, membershipActive: true },
    db: {}, auth: {}, sdk: {}
  }), /VERIFIED_SESSION_EMAIL_REQUIRED/);
});
