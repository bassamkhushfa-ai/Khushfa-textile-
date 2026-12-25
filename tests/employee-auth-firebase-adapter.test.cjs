'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeFirebaseAuthController } =
  require('../js/employee-auth-firebase-adapter');

function authSdk() {
  return {
    async signInWithEmailAndPassword() {},
    async createUserWithEmailAndPassword() {},
    async sendEmailVerification() {},
    async reload() {},
    async signOut() {}
  };
}

test('resolves membership only from the store member document using the authenticated UID', async () => {
  const calls = [];
  const user = { uid: 'manager-uid', email: 'manager@example.com', emailVerified: true };
  const auth = { currentUser: user };
  const docs = new Map([
    ['stores/manager-uid/members/manager-uid', {
      uid: 'manager-uid', email: 'manager@example.com', role: 'manager', active: true
    }]
  ]);
  const firestoreSdk = {
    doc: (_db, ...parts) => parts.join('/'),
    getDoc: async path => {
      calls.push(path);
      const data = docs.get(path);
      return { exists: () => !!data, data: () => data };
    },
    collection: (_db, ...parts) => parts.join('/'),
    getDocs: async path => ({ forEach() {} })
  };
  const controller = createEmployeeFirebaseAuthController({
    db: {}, auth, authSdk: authSdk(), firestoreSdk, onState() {}
  });
  const state = await controller.authorize(user);
  assert.equal(state.state, 'ready');
  assert.equal(state.session.role, 'manager');
  assert.deepEqual(calls, ['stores/manager-uid/members/manager-uid', 'stores/manager-uid/members/manager-uid']);
  assert.ok(calls.every(path => !path.startsWith('users/')),
    'auth must never fall back to legacy per-user sync paths');
});

test('legacy owner without an explicit membership is scoped to their own UID store', async () => {
  const user = { uid: 'legacy-owner', email: 'owner@example.com', emailVerified: true };
  const auth = { currentUser: user };
  const firestoreSdk = {
    doc: (_db, ...parts) => parts.join('/'),
    getDoc: async () => ({ exists: () => false }),
    collection: (_db, ...parts) => parts.join('/'),
    getDocs: async () => ({ forEach() {} })
  };
  const controller = createEmployeeFirebaseAuthController({
    db: {}, auth, authSdk: authSdk(), firestoreSdk, onState() {}
  });
  const state = await controller.authorize(user);
  assert.equal(state.state, 'ready');
  assert.equal(state.session.storeId, user.uid);
  assert.equal(state.session.role, 'manager');
  assert.equal(state.session.legacyManager, true);
});

test('employee store link without live membership is denied, never promoted to manager', async () => {
  const user = { uid: 'linked-staff', email: 'staff@example.com', emailVerified: true };
  const auth = { currentUser: user };
  const firestoreSdk = {
    doc: (_db, ...parts) => parts.join('/'),
    getDoc: async () => ({ exists: () => false }),
    collection: (_db, ...parts) => parts.join('/'),
    getDocs: async () => ({ forEach(fn) {
      fn({ data: () => ({ storeId: 'owner-store', active: true }) });
    }})
  };
  const controller = createEmployeeFirebaseAuthController({
    db: {}, auth, authSdk: authSdk(), firestoreSdk, onState() {}
  });
  const state = await controller.authorize(user);
  assert.equal(state.state, 'access-denied');
  assert.equal(state.session, null);
});

test('rejects membership resolution if the current Firebase user changed', async () => {
  const user = { uid: 'user-a', email: 'a@example.com', emailVerified: true };
  const auth = { currentUser: { uid: 'user-b', email: 'b@example.com', emailVerified: true } };
  const firestoreSdk = {
    doc: (_db, ...parts) => parts.join('/'),
    getDoc: async () => ({ exists: () => false }),
    collection: (_db, ...parts) => parts.join('/'),
    getDocs: async path => ({ forEach() {} })
  };
  const controller = createEmployeeFirebaseAuthController({
    db: {}, auth, authSdk: authSdk(), firestoreSdk, onState() {}
  });
  const state = await controller.authorize(user);
  assert.equal(state.state, 'access-denied');
  assert.match(state.error, /AUTH_SESSION_MISMATCH/);
});

test('discovers an invited employee store from their scoped link and verifies live membership', async () => {
  const user = { uid: 'staff-uid', email: 'staff@example.com', emailVerified: true };
  const auth = { currentUser: user };
  const calls = [];
  const firestoreSdk = {
    doc: (_db, ...parts) => parts.join('/'),
    collection: (_db, ...parts) => parts.join('/'),
    getDoc: async path => {
      calls.push(path);
      const data = path === 'stores/staff-uid/members/staff-uid' ? null : {
        uid: 'staff-uid', email: 'staff@example.com', role: 'employee', active: true
      };
      return { exists: () => !!data, data: () => data };
    },
    getDocs: async path => {
      calls.push(path);
      return { forEach(fn) {
        fn({ data: () => ({ storeId: 'manager-uid', role: 'employee', active: true }) });
      }};
    }
  };
  const controller = createEmployeeFirebaseAuthController({
    db: {}, auth, authSdk: authSdk(), firestoreSdk, onState() {}
  });
  const state = await controller.authorize(user);
  assert.equal(state.state, 'ready');
  assert.equal(state.session.storeId, 'manager-uid');
  assert.equal(state.session.role, 'employee');
  assert.deepEqual(calls, [
    'stores/staff-uid/members/staff-uid',
    'users/staff-uid/storeLinks',
    'stores/manager-uid/members/staff-uid'
  ]);
});

test('refuses ambiguous employee store links instead of guessing', async () => {
  const user = { uid: 'staff-uid', email: 'staff@example.com', emailVerified: true };
  const auth = { currentUser: user };
  const firestoreSdk = {
    doc: (_db, ...parts) => parts.join('/'),
    collection: (_db, ...parts) => parts.join('/'),
    getDoc: async () => ({ exists: () => false }),
    getDocs: async () => ({ forEach(fn) {
      fn({ data: () => ({ storeId: 'store-a', active: true }) });
      fn({ data: () => ({ storeId: 'store-b', active: true }) });
    }})
  };
  const controller = createEmployeeFirebaseAuthController({
    db: {}, auth, authSdk: authSdk(), firestoreSdk, onState() {}
  });
  const state = await controller.authorize(user);
  assert.equal(state.state, 'store-id-required');
  assert.equal(state.session, null);
});
