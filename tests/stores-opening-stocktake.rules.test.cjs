"use strict";
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } = require("firebase/firestore");

const PROJECT_ID = "demo-khushfa-stores-opening-stocktake";
const STORE = "stocktake-rules-store";
let env;
let managerDb;
let employeeDb;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(path.join(__dirname, "..", "security", "firestore.stores-measurements.rules"), "utf8")
    }
  });
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "stores", STORE, "members", "manager-1"), {
      uid: "manager-1", email: "manager@example.test", role: "manager", active: true
    });
    await setDoc(doc(db, "stores", STORE, "members", "employee-1"), {
      uid: "employee-1", email: "employee@example.test", role: "employee", active: true
    });
    await setDoc(doc(db, "stores", STORE, "members", "inactive-manager"), {
      uid: "inactive-manager", email: "inactive@example.test", role: "manager", active: false
    });
  });
  managerDb = env.authenticatedContext("manager-1", {
    email: "manager@example.test", email_verified: true
  }).firestore();
  employeeDb = env.authenticatedContext("employee-1", {
    email: "employee@example.test", email_verified: true
  }).firestore();
});

test.after(async () => { if (env) await env.cleanup(); });

test("verified active manager posts opening stocktake as one transaction", async () => {
  const api = await import("firebase/firestore");
  const { createStoresOpeningStocktake } = await import("../workers/employee-gateway/src/stores-opening-stocktake.mjs");
  const service = createStoresOpeningStocktake(api, managerDb, {
    uid: "manager-1", storeId: STORE, role: "manager",
    email: "manager@example.test", emailVerified: true
  });
  const result = await service.createOpeningStocktake({
    stocktakeId: "rules-count-1",
    lines: [
      { materialId: "mat-a", rollId: "roll-1", quantity: 11, warehouse: "1" },
      { materialId: "mat-b", rollId: "roll-2", quantity: 6.5, warehouse: "3" }
    ]
  });
  assert.equal(result.rollCount, 2);
  const balance = await getDoc(doc(managerDb, "stores", STORE, "rollBalances", "mat-a|roll-1"));
  const movement = await getDoc(doc(managerDb, "stores", STORE, "stockMovements", "opening_rules-count-1_0"));
  const stocktake = await getDoc(doc(managerDb, "stores", STORE, "openingStocktakes", "rules-count-1"));
  assert.equal(balance.data().available, 11);
  assert.equal(movement.data().reason, "opening-stocktake");
  assert.equal(stocktake.data().status, "posted");
});

test("employee, inactive manager, stranger, and unverified owner cannot create stocktake ledger writes", async () => {
  const api = await import("firebase/firestore");
  const { createStoresOpeningStocktake } = await import("../workers/employee-gateway/src/stores-opening-stocktake.mjs");
  const employeeService = createStoresOpeningStocktake(api, employeeDb, {
    uid: "employee-1", storeId: STORE, role: "manager",
    email: "employee@example.test", emailVerified: true
  });
  await assert.rejects(employeeService.createOpeningStocktake({
    stocktakeId: "employee-command", lines: [{ materialId: "m", rollId: "r", quantity: 2 }]
  }));
  const inactive = env.authenticatedContext("inactive-manager", {
    email: "inactive@example.test", email_verified: true
  }).firestore();
  const stranger = env.authenticatedContext("stranger", {
    email: "stranger@example.test", email_verified: true
  }).firestore();
  const unverified = env.authenticatedContext("unverified", {
    email: "unverified@example.test", email_verified: false
  }).firestore();
  const payload = {
    stocktakeId: "forbidden", actorUid: "stranger",
    movementIds: ["opening_forbidden_0"],
    linesByMovementId: { "opening_forbidden_0": { materialId: "m", rollId: "r", quantity: 2, warehouse: null } },
    status: "posted", createdAt: new Date()
  };
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "openingStocktakes", "employee-direct"), {
    ...payload, stocktakeId: "employee-direct", actorUid: "employee-1"
  }));
  await assertFails(setDoc(doc(inactive, "stores", STORE, "openingStocktakes", "inactive"), {
    ...payload, stocktakeId: "inactive", actorUid: "inactive-manager"
  }));
  await assertFails(setDoc(doc(stranger, "stores", STORE, "openingStocktakes", "stranger"), payload));
  await assertFails(setDoc(doc(unverified, "stores/unverified/openingStocktakes/blocked"), {
    ...payload, stocktakeId: "blocked", actorUid: "unverified"
  }));
});

test("opening movement cannot be created alone, updated, or deleted", async () => {
  const ref = doc(managerDb, "stores", STORE, "stockMovements", "forged-movement");
  await assertFails(setDoc(ref, {
    movementId: "forged-movement", operationId: "missing-stocktake",
    balanceDocumentId: "m|r", materialId: "m", rollId: "r",
    type: "in", quantity: 3, previousAvailable: 0, nextAvailable: 3,
    revision: 1, reason: "opening-stocktake", actorUid: "manager-1",
    createdAt: serverTimestamp()
  }));
  const balance = doc(managerDb, "stores", STORE, "rollBalances", "mat-a|roll-1");
  await assertFails(updateDoc(balance, { available: 999 }));
  await assertFails(deleteDoc(balance));
  const stocktake = doc(managerDb, "stores", STORE, "openingStocktakes", "rules-count-1");
  await assertFails(updateDoc(stocktake, { status: "rewritten" }));
  await assertFails(deleteDoc(stocktake));
});

test("member email must match verified auth email", async () => {
  const mismatched = env.authenticatedContext("manager-1", {
    email: "attacker@example.test", email_verified: true
  }).firestore();
  await assertFails(getDoc(doc(mismatched, "stores", STORE, "openingStocktakes", "rules-count-1")));
});
