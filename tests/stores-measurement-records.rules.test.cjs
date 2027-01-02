"use strict";
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, serverTimestamp } = require("firebase/firestore");

const PROJECT_ID = "demo-khushfa-measurement-records";
let env;

function record(recordId, ownerUid, extra = {}) {
  return {
    recordId, ownerUid, type: "curtain", title: "حساب الصالون",
    payload: { rooms: [] }, result: { total: 120 },
    schemaVersion: 1, createdAt: new Date(), updatedAt: new Date(),
    ...extra
  };
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(path.join(__dirname, "..", "security", "firestore.stores-measurements.rules"), "utf8") }
  });
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "stores/store-1/members/manager-1"), { role: "manager", active: true });
    await setDoc(doc(db, "stores/store-1/members/employee-1"), { role: "employee", active: true });
    await setDoc(doc(db, "stores/store-1/members/inactive-manager"), { role: "manager", active: false });
    await setDoc(doc(db, "stores/store-1/measurementRecords/seed-record"), record("seed-record", "manager-1"));
  });
});

test.after(async () => { if (env) await env.cleanup(); });

test("active manager can create, read, and list measurement snapshots", async () => {
  const db = env.authenticatedContext("manager-1", { email_verified: true }).firestore();
  const ref = doc(db, "stores/store-1/measurementRecords/manager-record");
  await assertSucceeds(setDoc(ref, record("manager-record", "manager-1", {
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  })));
  await assertSucceeds(getDoc(ref));
  await assertSucceeds(getDocs(collection(db, "stores/store-1/measurementRecords")));
});

test("verified legacy owner can create and read records in their own store", async () => {
  const db = env.authenticatedContext("legacy-owner", { email_verified: true }).firestore();
  const ref = doc(db, "stores/legacy-owner/measurementRecords/legacy-record");
  await assertSucceeds(setDoc(ref, record("legacy-record", "legacy-owner", {
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  })));
  await assertSucceeds(getDoc(ref));
});

test("employees cannot read, list, or create measurement records", async () => {
  const db = env.authenticatedContext("employee-1", { email_verified: true }).firestore();
  await assertFails(getDoc(doc(db, "stores/store-1/measurementRecords/seed-record")));
  await assertFails(getDocs(collection(db, "stores/store-1/measurementRecords")));
  await assertFails(setDoc(doc(db, "stores/store-1/measurementRecords/forged"), record("forged", "employee-1")));
});

test("inactive managers, unrelated users, and unverified legacy owners are denied", async () => {
  const inactive = env.authenticatedContext("inactive-manager", { email_verified: true }).firestore();
  const stranger = env.authenticatedContext("stranger", { email_verified: true }).firestore();
  const unverified = env.authenticatedContext("unverified-owner", { email_verified: false }).firestore();
  await assertFails(getDoc(doc(inactive, "stores/store-1/measurementRecords/seed-record")));
  await assertFails(getDoc(doc(stranger, "stores/store-1/measurementRecords/seed-record")));
  await assertFails(setDoc(
    doc(unverified, "stores/unverified-owner/measurementRecords/blocked"),
    record("blocked", "unverified-owner")
  ));
});

test("records reject financial fields, unknown fields, wrong owner, and invalid types", async () => {
  const db = env.authenticatedContext("manager-1", { email_verified: true }).firestore();
  const base = record("invalid", "manager-1");
  await assertFails(setDoc(doc(db, "stores/store-1/measurementRecords/with-profit"), {
    ...base, recordId: "with-profit", profit: 99
  }));
  await assertFails(setDoc(doc(db, "stores/store-1/measurementRecords/wrong-owner"), {
    ...base, recordId: "wrong-owner", ownerUid: "someone-else"
  }));
  await assertFails(setDoc(doc(db, "stores/store-1/measurementRecords/wrong-type"), {
    ...base, recordId: "wrong-type", type: "inventory"
  }));
  await assertFails(setDoc(doc(db, "stores/store-1/measurementRecords/wrong-payload"), {
    ...base, recordId: "wrong-payload", payload: []
  }));
});

test("measurement snapshots are append-only and cannot be updated or deleted", async () => {
  const db = env.authenticatedContext("manager-1", { email_verified: true }).firestore();
  const ref = doc(db, "stores/store-1/measurementRecords/seed-record");
  await assertFails(updateDoc(ref, { title: "تعديل" }));
  await assertFails(deleteDoc(ref));
});
