'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeInvitationFirestoreAdapter } =
  require('../js/employee-invitation-firestore-adapter');

class FakeTimestamp {
  constructor(ms) { this.ms = ms; }
  toMillis() { return this.ms; }
}

function clone(value) {
  if (value instanceof FakeTimestamp) return new FakeTimestamp(value.ms);
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]));
  }
  return value;
}

function harness({ uid, email, role = 'manager', storeId = 'manager-uid',
  managerActive = true, employeeActive = true, now = 100000 } = {}) {
  const docs = new Map();
  const managerUid = storeId;
  docs.set(`stores/${storeId}/members/${managerUid}`, {
    uid: managerUid, email: 'manager@example.com', role: 'manager', active: managerActive
  });
  const employeeUid = 'staff-uid';
  if (employeeActive !== null) docs.set(`stores/${storeId}/members/${employeeUid}`, {
    uid: employeeUid, email: 'staff@example.com', role: 'employee', active: employeeActive
  });
  const db = {};
  const ref = (...parts) => parts.join('/');
  const snap = (value, id) => ({
    id,
    exists: () => value !== undefined,
    data: () => value === undefined ? undefined : clone(value)
  });
  const sdk = {
    doc: (_db, ...parts) => ref(...parts),
    collection: (_db, ...parts) => ref(...parts),
    getDoc: async key => snap(docs.get(key), key.split('/').pop()),
    getDocs: async prefix => ({
      forEach(fn) {
        for (const [key, value] of docs) {
          if (key.startsWith(prefix + '/')) fn(snap(value, key.split('/').pop()));
        }
      }
    }),
    Timestamp: { fromMillis: ms => new FakeTimestamp(ms) },
    async runTransaction(_db, callback) {
      const writes = [];
      const tx = {
        get: async key => snap(docs.get(key), key.split('/').pop()),
        set: (key, value) => writes.push({ type: 'set', key, value }),
        update: (key, value) => writes.push({ type: 'update', key, value })
      };
      const result = await callback(tx);
      for (const write of writes) {
        if (write.type === 'set') docs.set(write.key, clone(write.value));
        else {
          const old = docs.get(write.key);
          if (!old) throw new Error('FAKE_DOCUMENT_MISSING');
          docs.set(write.key, { ...old, ...structuredClone(write.value) });
        }
      }
      return result;
    }
  };
  const auth = { currentUser: {
    uid: uid || managerUid,
    email: email || 'manager@example.com',
    emailVerified: true
  }};
  const managerSession = {
    uid: managerUid, email: 'manager@example.com', storeId,
    role: 'manager', emailVerified: true, membershipActive: true
  };
  const manager = createEmployeeInvitationFirestoreAdapter({
    db, auth, sdk, session: managerSession,
    createId: () => 'invite-1', now: () => now
  });
  return { db, docs, sdk, auth, managerSession, manager, now };
}

test('manager creates a time-limited invitation only with active manager membership', async () => {
  const h = harness();
  const invite = await h.manager.createInvite(' Staff@Example.com ');
  assert.deepEqual(invite, {
    storeId: 'manager-uid', inviteId: 'invite-1',
    email: 'staff@example.com', expiresAt: h.now + 30 * 24 * 60 * 60 * 1000
  });
  const stored = h.docs.get('stores/manager-uid/invites/invite-1');
  assert.equal(stored.status, 'pending');
  assert.equal(stored.role, 'employee');
  assert.equal(stored.createdBy, 'manager-uid');
  assert.equal(stored.expiresAt.toMillis(), invite.expiresAt);
  assert.equal(stored.createdAt.toMillis(), h.now);
});

test('employee accepts a matching invitation with one atomic membership transaction', async () => {
  const h = harness({ employeeActive: null });
  await h.manager.createInvite('staff@example.com');
  h.auth.currentUser = {
    uid: 'staff-uid', email: 'staff@example.com', emailVerified: true
  };
  const employee = createEmployeeInvitationFirestoreAdapter({
    db: h.db, auth: h.auth, sdk: h.sdk,
    session: {
      uid: 'staff-uid', email: 'staff@example.com', storeId: 'manager-uid',
      role: 'employee', emailVerified: true, membershipActive: false
    },
    now: () => h.now + 1000
  });
  const accepted = await employee.acceptInvite({
    storeId: 'manager-uid', inviteId: 'invite-1'
  });
  assert.equal(accepted.atomic, true);
  assert.deepEqual(h.docs.get('stores/manager-uid/members/staff-uid'), {
    uid: 'staff-uid', email: 'staff@example.com', role: 'employee',
    active: true, inviteId: 'invite-1', createdAt: new FakeTimestamp(h.now + 1000)
  });
  const invite = h.docs.get('stores/manager-uid/invites/invite-1');
  assert.equal(invite.status, 'accepted');
  assert.equal(invite.acceptedBy, 'staff-uid');
  // Store link is only a discovery hint; live membership remains authoritative.
  assert.deepEqual(h.docs.get('users/staff-uid/storeLinks/manager-uid'), {
    storeId: 'manager-uid',
    role: 'employee',
    active: true,
    createdAt: new FakeTimestamp(h.now + 1000)
  });
});

test('acceptance rejects unverified, mismatched, expired and existing-member cases without writes', async () => {
  const h = harness({ employeeActive: null });
  await h.manager.createInvite('staff@example.com');
  h.auth.currentUser = { uid: 'staff-uid', email: 'intruder@example.com', emailVerified: true };
  const employee = createEmployeeInvitationFirestoreAdapter({
    db: h.db, auth: h.auth, sdk: h.sdk, session: null, now: () => h.now + 1000
  });
  await assert.rejects(employee.acceptInvite({ storeId: 'manager-uid', inviteId: 'invite-1' }),
    /invitation-email-mismatch/);
  assert.equal(h.docs.get('stores/manager-uid/invites/invite-1').status, 'pending');
  h.auth.currentUser.email = 'staff@example.com';
  h.auth.currentUser.emailVerified = false;
  await assert.rejects(employee.acceptInvite({ storeId: 'manager-uid', inviteId: 'invite-1' }),
    /EMAIL_NOT_VERIFIED/);
  h.auth.currentUser.emailVerified = true;
  const expired = h.docs.get('stores/manager-uid/invites/invite-1');
  expired.expiresAt = new FakeTimestamp(h.now - 1);
  h.docs.set('stores/manager-uid/invites/invite-1', expired);
  await assert.rejects(employee.acceptInvite({ storeId: 'manager-uid', inviteId: 'invite-1' }),
    /invitation-expired/);
  assert.equal(h.docs.has('stores/manager-uid/members/staff-uid'), false);
  h.docs.set('stores/manager-uid/members/staff-uid', {
    uid: 'staff-uid', email: 'staff@example.com', role: 'employee', active: true
  });
  const pending = h.docs.get('stores/manager-uid/invites/invite-1');
  pending.expiresAt = new FakeTimestamp(h.now + 5000);
  h.docs.set('stores/manager-uid/invites/invite-1', pending);
  await assert.rejects(employee.acceptInvite({ storeId: 'manager-uid', inviteId: 'invite-1' }),
    /MEMBERSHIP_ALREADY_EXISTS/);
});

test('manager can list and deactivate employees but cannot target manager memberships', async () => {
  const h = harness();
  assert.equal((await h.manager.listEmployees()).length, 1);
  const changed = await h.manager.setEmployeeActive('staff-uid', false);
  assert.equal(changed.active, false);
  assert.equal(h.docs.get('stores/manager-uid/members/staff-uid').active, false);
  await assert.rejects(h.manager.setEmployeeActive('manager-uid', false),
    /EMPLOYEE_MEMBERSHIP_REQUIRED/);
});

test('inactive manager cannot create invitations or deactivate employees', async () => {
  const h = harness({ managerActive: false });
  await assert.rejects(h.manager.createInvite('staff@example.com'),
    /ACTIVE_MANAGER_MEMBERSHIP_REQUIRED/);
  await assert.rejects(h.manager.setEmployeeActive('staff-uid', false),
    /ACTIVE_MANAGER_MEMBERSHIP_REQUIRED/);
});
