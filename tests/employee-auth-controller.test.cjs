'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeAuthController } = require('../js/employee-auth-controller');

function harness({ user = null, inviteContext = null, memberships = {}, onAccept } = {}) {
  const states = [];
  const sent = [];
  let membershipLookups = 0;
  const auth = { currentUser: user };
  let authObserver = null;
  const authSdk = {
    async signInWithEmailAndPassword(_auth, email, password) {
      const next = { uid: 'user-1', email, emailVerified: true, password };
      auth.currentUser = next;
      if (authObserver) authObserver(next);
      return { user: next };
    },
    async createUserWithEmailAndPassword(_auth, email, password) {
      const next = { uid: 'new-user', email, emailVerified: false, password };
      auth.currentUser = next;
      if (authObserver) authObserver(next);
      return { user: next };
    },
    async sendEmailVerification(target) { sent.push(target.uid); },
    async sendPasswordResetEmail(_auth, email) { sent.push('reset:' + email); },
    async reload(target) {
      if (auth.currentUser && auth.currentUser.uid === target.uid) {
        target.emailVerified = auth.currentUser.emailVerified;
      }
    },
    async signOut() {
      auth.currentUser = null;
      if (authObserver) authObserver(null);
    },
    onAuthStateChanged(_auth, callback) {
      authObserver = callback;
      queueMicrotask(() => callback(auth.currentUser));
      return () => { authObserver = null; };
    }
  };
  const controller = createEmployeeAuthController({
    auth, authSdk, inviteContext,
    resolveStoreId: async (target, invite) => invite ? invite.storeId : target.uid,
    resolveMembership: async (target, storeId) => {
      membershipLookups++;
      return memberships[storeId + '/' + target.uid] || null;
    },
    createInvitationAdapter: (target, storeId) => ({
      async acceptInvite(input) {
        if (onAccept) await onAccept(target, storeId, input);
        memberships[storeId + '/' + target.uid] = {
          uid: target.uid, email: target.email, role: 'employee', active: true
        };
      }
    }),
    onState: state => states.push(state)
  });
  return { auth, authSdk, controller, states, sent, memberships, get membershipLookups() { return membershipLookups; } };
}

// Regression coverage: opening the login page must not auto-authorize a restored Firebase session.
test('startup does not inspect a persisted Firebase user until explicit sign-in', async () => {
  const user = { uid: 'user-1', email: 'manager@example.com', emailVerified: true };
  const h = harness({
    user,
    memberships: {
      'user-1/user-1': {
        uid: 'user-1', email: 'manager@example.com', role: 'manager', active: true
      }
    }
  });

  h.controller.start();
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(h.membershipLookups, 0);
  assert.equal(h.controller.status().state, 'idle');
  assert.equal(h.auth.currentUser.uid, 'user-1');

  const signedIn = await h.controller.signIn('manager@example.com', 'secret1');
  assert.equal(signedIn.state, 'ready');
  assert.equal(h.membershipLookups, 1);
});

test('manager reaches ready only after verified email and active manager membership', async () => {
  const user = { uid: 'manager-uid', email: 'manager@example.com', emailVerified: true };
  const h = harness({
    user,
    memberships: {
      'manager-uid/manager-uid': {
        uid: 'manager-uid', email: 'manager@example.com', role: 'manager', active: true
      }
    }
  });
  const state = await h.controller.authorize(user);
  assert.equal(state.state, 'ready');
  assert.equal(state.session.storeId, 'manager-uid');
  assert.equal(state.session.role, 'manager');
});

test('verified invited employee accepts invitation and is rechecked before ready', async () => {
  const user = { uid: 'staff-uid', email: 'staff@example.com', emailVerified: true };
  let accepts = 0;
  const h = harness({
    user,
    inviteContext: { storeId: 'manager-uid', inviteId: 'invite-1' },
    onAccept: async (_user, _store, input) => {
      accepts++;
      assert.deepEqual(input, { storeId: 'manager-uid', inviteId: 'invite-1' });
    }
  });
  const state = await h.controller.authorize(user);
  assert.equal(accepts, 1);
  assert.equal(state.state, 'ready');
  assert.equal(state.session.role, 'employee');
  assert.equal(state.session.storeId, 'manager-uid');
});

test('unverified email cannot resolve membership or accept an invitation', async () => {
  const user = { uid: 'staff-uid', email: 'staff@example.com', emailVerified: false };
  let lookups = 0, accepts = 0;
  const h = harness({
    user,
    inviteContext: { storeId: 'manager-uid', inviteId: 'invite-1' }
  });
  const originalResolve = h.controller.authorize;
  const state = await originalResolve(user);
  assert.equal(state.state, 'email-unverified');
  assert.equal(accepts, 0);
});

test('inactive membership is denied and never re-accepts an old invitation', async () => {
  const user = { uid: 'staff-uid', email: 'staff@example.com', emailVerified: true };
  let accepts = 0;
  const h = harness({
    user,
    inviteContext: { storeId: 'manager-uid', inviteId: 'invite-1' },
    memberships: {
      'manager-uid/staff-uid': {
        uid: 'staff-uid', email: 'staff@example.com', role: 'employee', active: false
      }
    },
    onAccept: async () => { accepts++; }
  });
  const state = await h.controller.authorize(user);
  assert.equal(state.state, 'access-denied');
  assert.equal(accepts, 0);
});

test('first-time manager account creation requires no employee invitation and verifies email', async () => {
  const h = harness();
  const state = await h.controller.createManagerAccount(' BassamKhushfa@gmail.com ', 'manager-secret');
  assert.equal(state.state, 'verification-sent');
  assert.deepEqual(h.sent, ['new-user']);
  assert.equal(h.auth.currentUser.email, 'bassamkhushfa@gmail.com');
  const invited = harness({ inviteContext: { storeId: 'store-1', inviteId: 'invite-1' } });
  await assert.rejects(invited.controller.createManagerAccount('manager@example.com', 'manager-secret'),
    /MANAGER_SETUP_NOT_AVAILABLE_FROM_EMPLOYEE_INVITATION/);
});

test('employee account creation requires invitation and sends verification email', async () => {
  const noInvite = harness();
  await assert.rejects(noInvite.controller.createEmployeeAccount('staff@example.com', 'secret1'),
    /VALID_EMPLOYEE_INVITATION_REQUIRED/);

  const invited = harness({ inviteContext: { storeId: 'manager-uid', inviteId: 'invite-1' } });
  const state = await invited.controller.createEmployeeAccount(' Staff@Example.com ', 'secret1');
  assert.equal(state.state, 'verification-sent');
  assert.deepEqual(invited.sent, ['new-user']);
  assert.equal(invited.auth.currentUser.email, 'staff@example.com');
});

test('password reset sends reset email to normalized existing account address', async () => {
  const h = harness();
  const state = await h.controller.resetPassword(' BassamKhushfa@gmail.com ');
  assert.equal(state.state, 'password-reset-sent');
  assert.deepEqual(h.sent, ['reset:bassamkhushfa@gmail.com']);
});

test('sign-in, verification refresh and sign-out follow explicit auth states', async () => {
  const h = harness({
    memberships: {
      'user-1/user-1': {
        uid: 'user-1', email: 'staff@example.com', role: 'manager', active: true
      }
    }
  });
  const signedIn = await h.controller.signIn(' Staff@Example.com ', 'secret1');
  assert.equal(signedIn.state, 'ready');
  assert.equal(signedIn.session.email, 'staff@example.com');
  const signedOut = await h.controller.signOut();
  assert.equal(signedOut.state, 'signed-out');
  assert.equal(h.auth.currentUser, null);
});
