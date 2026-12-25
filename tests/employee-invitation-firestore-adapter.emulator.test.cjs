'use strict';

const { readFileSync } = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  initializeTestEnvironment, assertSucceeds, assertFails
} = require('@firebase/rules-unit-testing');
const {
  doc, getDoc, collection, getDocs, runTransaction, Timestamp, setDoc
} = require('firebase/firestore');
const { createEmployeeInvitationFirestoreAdapter } =
  require('../js/employee-invitation-firestore-adapter');

const PROJECT = 'demo-khushfa-invite-adapter';
const STORE = 'manager-uid';
const MANAGER = STORE;
const EMPLOYEE = 'staff-uid';
let env;

function context(uid, email) {
  return env.authenticatedContext(uid, {
    email, email_verified: true
  }).firestore();
}

function adapter(db, user, session, createId) {
  return createEmployeeInvitationFirestoreAdapter({
    db,
    auth: { currentUser: user },
    sdk: { doc, getDoc, collection, getDocs, runTransaction, Timestamp },
    session,
    createId: createId || (() => 'invite-1')
  });
}

test('Firestore invitation adapter creates, atomically accepts, lists and deactivates employees', async t => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync('security/firestore.rules.candidate', 'utf8') }
  });
  t.after(async () => env.cleanup());

  const managerDb = context(MANAGER, 'manager@example.com');
  const employeeDb = context(EMPLOYEE, 'staff@example.com');

  await env.withSecurityRulesDisabled(async admin => {
    await setDoc(doc(admin.firestore(), 'stores', STORE, 'members', MANAGER), {
      uid: MANAGER, email: 'manager@example.com', role: 'manager', active: true
    });
  });

  const manager = adapter(managerDb, {
    uid: MANAGER, email: 'manager@example.com', emailVerified: true
  }, {
    uid: MANAGER, email: 'manager@example.com', storeId: STORE,
    role: 'manager', emailVerified: true, membershipActive: true
  });

  const invitation = await assertSucceeds(manager.createInvite('staff@example.com'));
  assert.equal(invitation.storeId, STORE);
  assert.equal(invitation.inviteId, 'invite-1');

  const employee = adapter(employeeDb, {
    uid: EMPLOYEE, email: 'staff@example.com', emailVerified: true
  }, {
    uid: EMPLOYEE, email: 'staff@example.com', storeId: STORE,
    role: 'employee', emailVerified: true, membershipActive: false
  });
  const accepted = await assertSucceeds(employee.acceptInvite({
    storeId: STORE, inviteId: invitation.inviteId
  }));
  assert.equal(accepted.atomic, true);

  const membership = await assertSucceeds(getDoc(doc(employeeDb, 'stores', STORE, 'members', EMPLOYEE)));
  assert.equal(membership.data().active, true);
  assert.equal(membership.data().role, 'employee');

  const employees = await assertSucceeds(manager.listEmployees());
  assert.equal(employees.length, 1);
  assert.equal(employees[0].uid, EMPLOYEE);
  assert.equal(employees[0].active, true);

  await env.withSecurityRulesDisabled(async admin => {
    await setDoc(doc(admin.firestore(), 'stores', STORE, 'employeeViews', 'cats', 'items', 'cat-1'), {
      id: 'cat-1', name: 'Catalog'
    });
  });
  await assertSucceeds(manager.setEmployeeActive(EMPLOYEE, false));
  const inactive = await assertSucceeds(getDoc(doc(managerDb, 'stores', STORE, 'members', EMPLOYEE)));
  assert.equal(inactive.data().active, false);
  // A member may still read their own membership document to learn that access is inactive,
  // but must lose access to every shared employee view immediately.
  await assertFails(getDoc(doc(employeeDb, 'stores', STORE, 'employeeViews', 'cats', 'items', 'cat-1')));
});

test('wrong email cannot accept another employee invitation', async t => {
  env = await initializeTestEnvironment({
    projectId: PROJECT + '-wrong-email',
    firestore: { rules: readFileSync('security/firestore.rules.candidate', 'utf8') }
  });
  t.after(async () => env.cleanup());

  const managerDb = context(MANAGER, 'manager@example.com');
  await env.withSecurityRulesDisabled(async admin => {
    await setDoc(doc(admin.firestore(), 'stores', STORE, 'members', MANAGER), {
      uid: MANAGER, email: 'manager@example.com', role: 'manager', active: true
    });
  });
  const manager = adapter(managerDb, {
    uid: MANAGER, email: 'manager@example.com', emailVerified: true
  }, {
    uid: MANAGER, email: 'manager@example.com', storeId: STORE,
    role: 'manager', emailVerified: true, membershipActive: true
  });
  await assertSucceeds(manager.createInvite('staff@example.com'));

  const intruderDb = context('intruder-uid', 'intruder@example.com');
  const intruder = adapter(intruderDb, {
    uid: 'intruder-uid', email: 'intruder@example.com', emailVerified: true
  }, null);
  await assertFails(intruder.acceptInvite({ storeId: STORE, inviteId: 'invite-1' }));
});
