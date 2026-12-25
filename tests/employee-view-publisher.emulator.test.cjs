'use strict';

const { readFileSync } = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  initializeTestEnvironment, assertSucceeds, assertFails
} = require('@firebase/rules-unit-testing');
const {
  doc, collection, getDoc, getDocs, setDoc, writeBatch
} = require('firebase/firestore');
const { createEmployeeViewPublicationPlan } = require('../js/employee-view-publication-plan');
const { createEmployeeViewPublisher } = require('../js/employee-view-publisher');

const PROJECT = 'demo-khushfa-publisher';
const STORE = 'manager-uid';
const MANAGER = 'manager-uid';
const EMPLOYEE = 'staff-uid';
let env;

const managerSession = {
  uid: MANAGER, email: 'manager@example.com',
  storeId: STORE, role: 'manager'
};
const snapshot = {
  employee: { collections: {
    fabs: [], cats: [], whf: [], whs: [], invg: [], inv: [], stkg: [{ id: 'stock-group-1', name: 'بالمن' }],
    sal: [{
      id: 'sale-1', no: 'S-1', ts: 1, paid: 12,
      lines: [{ name: 'Fabric', q: 2, p: 6 }],
      priceEdits: [{ lineIndex: 0, oldPrice: 5, newPrice: 6, at: 2 }]
    }],
    stk: [{
      id: 'material-1', name: 'Fabric', open: 20,
      rolls: [{ id: 'roll-1', name: 'Roll', open: 20 }]
    }],
    mov: [{ id: 'move-1', mid: 'material-1', t: 'out', q: 2 }],
    customerAccounts: [{ id: 'customer-1', customerKey: 'key-1', name: 'Customer' }]
  }}
};

function context(uid, email) {
  return env.authenticatedContext(uid, {
    email, email_verified: true
  }).firestore();
}

test('manager publisher writes real employee views that employee can query safely', async t => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync('security/firestore.rules.candidate', 'utf8') }
  });
  t.after(async () => env.cleanup());

  const managerDb = context(MANAGER, 'manager@example.com');
  const employeeDb = context(EMPLOYEE, 'staff@example.com');

  await env.withSecurityRulesDisabled(async admin => {
    const fdb = admin.firestore();
    await setDoc(doc(fdb, 'stores', STORE, 'members', MANAGER), {
      uid: MANAGER, email: 'manager@example.com', role: 'manager', active: true
    });
    await setDoc(doc(fdb, 'stores', STORE, 'members', EMPLOYEE), {
      uid: EMPLOYEE, email: 'staff@example.com', role: 'employee', active: true
    });
  });

  const publisher = createEmployeeViewPublisher({
    db: managerDb,
    auth: { currentUser: { uid: MANAGER, email: 'manager@example.com', emailVerified: true } },
    sdk: { doc, getDoc, writeBatch },
    session: managerSession
  });
  const plan = createEmployeeViewPublicationPlan(snapshot, STORE);
  const published = await publisher.publish(plan);
  assert.equal(published.published, true);
  assert.equal(published.writeCount, 8);

  // A repeated snapshot must not attempt to overwrite append-only price history.
  const repeated = await publisher.publish(plan);
  assert.equal(repeated.published, true);
  assert.equal(repeated.writeCount, 7);
  assert.equal(repeated.skippedExistingCount, 1);

  // The same immutable history ID cannot be republished with altered content.
  const alteredSnapshot = structuredClone(snapshot);
  alteredSnapshot.employee.collections.sal[0].priceEdits[0].newPrice = 99;
  const alteredPlan = createEmployeeViewPublicationPlan(alteredSnapshot, STORE);
  await assert.rejects(
    publisher.publish(alteredPlan),
    /EMPLOYEE_VIEW_IMMUTABLE_DOCUMENT_CONFLICT/
  );

  const sales = await assertSucceeds(getDocs(collection(
    employeeDb, 'stores', STORE, 'employeeViews', 'sales', 'items'
  )));
  assert.equal(sales.size, 1);
  const lines = await assertSucceeds(getDocs(collection(
    employeeDb, 'stores', STORE, 'employeeViews', 'sales', 'items', 'sale-1', 'lines'
  )));
  assert.equal(lines.size, 1);
  const edits = await assertSucceeds(getDocs(collection(
    employeeDb, 'stores', STORE, 'employeeViews', 'sales', 'items', 'sale-1', 'priceEdits'
  )));
  assert.equal(edits.size, 1);
  const stockGroups = await assertSucceeds(getDocs(collection(
    employeeDb, 'stores', STORE, 'employeeViews', 'stkg', 'items'
  )));
  assert.equal(stockGroups.size, 1);
  const inventory = await assertSucceeds(getDocs(collection(
    employeeDb, 'stores', STORE, 'employeeViews', 'inventory', 'items'
  )));
  assert.equal(inventory.size, 1);
  const rolls = await assertSucceeds(getDocs(collection(
    employeeDb, 'stores', STORE, 'employeeViews', 'inventory', 'items', 'material-1', 'rolls'
  )));
  assert.equal(rolls.size, 1);
  const movements = await assertSucceeds(getDocs(collection(
    employeeDb, 'stores', STORE, 'employeeViews', 'movements', 'items'
  )));
  assert.equal(movements.size, 1);
  const customers = await assertSucceeds(getDocs(collection(
    employeeDb, 'stores', STORE, 'employeeViews', 'customerAccounts', 'items'
  )));
  assert.equal(customers.size, 1);

  const sale = await assertSucceeds(getDoc(doc(employeeDb, 'stores', STORE, 'employeeViews', 'sales', 'items', 'sale-1')));
  assert.equal(sale.data().no, 'S-1');
  assert.equal(sale.data().paid, undefined,
    'payment amounts must not be published to employee invoice views');
  await assertFails(getDocs(collection(employeeDb, 'stores', STORE, 'sales')));
  await assertFails(getDocs(collection(employeeDb, 'stores', STORE, 'purchases')));
  await assertFails(setDoc(doc(employeeDb, 'stores', STORE, 'employeeViews', 'sales', 'items', 'forged'), {
    id: 'forged', no: 'S-2', ts: 2, profit: 999
  }));
});

test('publisher refuses to write when manager membership is inactive', async t => {
  env = await initializeTestEnvironment({
    projectId: PROJECT + '-inactive',
    firestore: { rules: readFileSync('security/firestore.rules.candidate', 'utf8') }
  });
  t.after(async () => env.cleanup());
  const managerDb = context(MANAGER, 'manager@example.com');
  await env.withSecurityRulesDisabled(async admin => {
    await setDoc(doc(admin.firestore(), 'stores', STORE, 'members', MANAGER), {
      uid: MANAGER, email: 'manager@example.com', role: 'manager', active: false
    });
  });
  const publisher = createEmployeeViewPublisher({
    db: managerDb,
    auth: { currentUser: { uid: MANAGER, email: 'manager@example.com', emailVerified: true } },
    sdk: { doc, getDoc, writeBatch },
    session: managerSession
  });
  await assert.rejects(
    publisher.publish(createEmployeeViewPublicationPlan(snapshot, STORE)),
    /MEMBERSHIP_NOT_ACTIVE_MANAGER/
  );
});
