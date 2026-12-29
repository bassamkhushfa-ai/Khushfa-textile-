"use strict";
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } = require("firebase/firestore");

const PROJECT_ID = "demo-khushfa-stores-sale-requests";
const STORE = "sale-request-store";
let env;
let manager;
let employee;
let inactive;
let stranger;
let unverified;

const requestData = (uid) => ({
  requestId: "req_test12345",
  kind: "retail",
  createdAt: Date.now(),
  customerName: "زبون تجريبي",
  createdBy: uid,
  status: "pending",
  lines: [{ materialId: "mat-a", rollId: "roll-a", quantity: 2.5, salePrice: 12 }]
});

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(path.join(__dirname, "..", "security", "firestore.stores-measurements.rules"), "utf8") }
  });
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const members = [
      ["manager-1", "manager@example.test", "manager", true],
      ["employee-1", "employee@example.test", "employee", true],
      ["inactive-1", "inactive@example.test", "employee", false]
    ];
    for (const [uid, email, role, active] of members) {
      await setDoc(doc(db, "stores", STORE, "members", uid), { uid, email, role, active });
    }
  });
  manager = env.authenticatedContext("manager-1", { email: "manager@example.test", email_verified: true }).firestore();
  employee = env.authenticatedContext("employee-1", { email: "employee@example.test", email_verified: true }).firestore();
  inactive = env.authenticatedContext("inactive-1", { email: "inactive@example.test", email_verified: true }).firestore();
  stranger = env.authenticatedContext("stranger-1", { email: "stranger@example.test", email_verified: true }).firestore();
  unverified = env.authenticatedContext("employee-1", { email: "employee@example.test", email_verified: false }).firestore();
});

test.after(async () => { if (env) await env.cleanup(); });

test("active verified employee creates a pending sale request without stock or finance fields", async () => {
  const ref = doc(employee, "stores", STORE, "saleRequests", "req_test12345");
  await assertSucceeds(setDoc(ref, requestData("employee-1")));
  const saved = await getDoc(ref);
  assert.equal(saved.data().status, "pending");
  assert.equal(saved.data().lines[0].quantity, 2.5);
  assert.equal(Object.hasOwn(saved.data(), "purchaseCost"), false);
  assert.equal(Object.hasOwn(saved.data(), "stockChanges"), false);
});

test("employee cannot forge identity, add finance fields, approve, or delete a request", async () => {
  const forged = doc(employee, "stores", STORE, "saleRequests", "req_forged123");
  await assertFails(setDoc(forged, { ...requestData("someone-else"), requestId: "req_forged123" }));
  const withCost = doc(employee, "stores", STORE, "saleRequests", "req_cost123");
  await assertFails(setDoc(withCost, { ...requestData("employee-1"), requestId: "req_cost123", purchaseCost: 1 }));
  const existing = doc(employee, "stores", STORE, "saleRequests", "req_test12345");
  await assertFails(updateDoc(existing, { status: "approved" }));
  await assertFails(deleteDoc(existing));
});

test("inactive, unverified, and unrelated users cannot create sale requests", async () => {
  await assertFails(setDoc(doc(inactive, "stores", STORE, "saleRequests", "req_inactive"), { ...requestData("inactive-1"), requestId: "req_inactive" }));
  await assertFails(setDoc(doc(unverified, "stores", STORE, "saleRequests", "req_unverified"), { ...requestData("employee-1"), requestId: "req_unverified" }));
  await assertFails(setDoc(doc(stranger, "stores", STORE, "saleRequests", "req_stranger"), { ...requestData("stranger-1"), requestId: "req_stranger" }));
});

test("manager can read and reject a pending request but cannot approve it", async () => {
  const ref = doc(manager, "stores", STORE, "saleRequests", "req_test12345");
  await assertSucceeds(getDoc(ref));
  await assertSucceeds(updateDoc(ref, {
    status: "rejected", reviewedBy: "manager-1", reviewedAt: serverTimestamp(), managerNote: "مراجعة تجريبية"
  }));
  const second = doc(manager, "stores", STORE, "saleRequests", "req_approve123");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "saleRequests", "req_approve123"), requestData("employee-1"));
  });
  await assertFails(updateDoc(second, {
    status: "approved", reviewedBy: "manager-1", reviewedAt: serverTimestamp()
  }));
});
