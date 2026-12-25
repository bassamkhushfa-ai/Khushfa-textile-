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
    }
  };
  const controller = createEmployeeFirebaseAuthController({
    db: {}, auth, authSdk: authSdk(), firestoreSdk, onState() {}
  });
  const state = await controller.authorize(user);
  assert.equal(state.state, 'ready');
  assert.equal(state.session.role, 'manager');
  assert.deepEqual(calls, ['stores/manager-uid/members/manager-uid']);
  assert.ok(calls.every(path => !path.startsWith('users/')),
    'auth must never fall back to legacy per-user sync paths');
});

test('missing membership is denied and does not infer a manager role', async () => {
  const user = { uid: 'uninvited-uid', email: 'staff@example.com', emailVerified: true };
  const auth = { currentUser: user };
  const calls = [];
  const firestoreSdk = {
    doc: (_db, ...parts) => parts.join('/'),
    getDoc: async path => {
      calls.push(path);
      return { exists: () => false };
    }
  };
  const controller = createEmployeeFirebaseAuthController({
    db: {}, auth, authSdk: authSdk(), firestoreSdk, onState() {}
  });
  const state = await controller.authorize(user);
  assert.equal(state.state, 'access-denied');
  assert.equal(state.session, null);
  assert.deepEqual(calls, ['stores/uninvited-uid/members/uninvited-uid']);
});

test('rejects membership resolution if the current Firebase user changed', async () => {
  const user = { uid: 'user-a', email: 'a@example.com', emailVerified: true };
  const auth = { currentUser: { uid: 'user-b', email: 'b@example.com', emailVerified: true } };
  const firestoreSdk = {
    doc: (_db, ...parts) => parts.join('/'),
    getDoc: async () => ({ exists: () => false })
  };
  const controller = createEmployeeFirebaseAuthController({
    db: {}, auth, authSdk: authSdk(), firestoreSdk, onState() {}
  });
  const state = await controller.authorize(user);
  assert.equal(state.state, 'access-denied');
  assert.match(state.error, /AUTH_SESSION_MISMATCH/);
});
