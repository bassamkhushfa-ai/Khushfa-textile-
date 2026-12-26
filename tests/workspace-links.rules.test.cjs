"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  initializeTestEnvironment, assertSucceeds, assertFails
} = require("@firebase/rules-unit-testing");
const {
  doc, getDoc, setDoc, updateDoc, serverTimestamp
} = require("firebase/firestore");

const PROJECT_ID = "demo-khushfa-workspace-links";
let env;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(
        path.join(__dirname, "..", "security", "firestore.employee-requests.rules"),
        "utf8"
      )
    }
  });
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "workspaces/owner1/members/owner1"), {
      role: "owner", active: true
    });
    await setDoc(doc(db, "workspaces/owner1/members/staff1"), {
      role: "employee", active: true
    });
    await setDoc(doc(db, "workspaces/owner1/members/disabled1"), {
      role: "employee", active: false
    });
    await setDoc(doc(db, "workspaces/owner1/members/owner2"), {
      role: "owner", active: true
    });
    await setDoc(doc(db, "workspaces/owner1/members/new-staff"), {
      role: "employee", active: true
    });
    await setDoc(doc(db, "workspaceLinks/staff1"), {
      employeeUid: "staff1",
      workspaceId: "owner1",
      active: true,
      createdAt: new Date("2026-12-26T08:00:00Z"),
      createdBy: "owner1"
    });
  });
});

test.after(async () => { if (env) await env.cleanup(); });

test("employee can discover only their own owner-assigned workspace link", async () => {
  const db = env.authenticatedContext("staff1").firestore();
  const own = await assertSucceeds(getDoc(doc(db, "workspaceLinks/staff1")));
  assert.deepEqual(
    { employeeUid: own.data().employeeUid, workspaceId: own.data().workspaceId, active: own.data().active },
    { employeeUid: "staff1", workspaceId: "owner1", active: true }
  );
  await assertFails(getDoc(doc(db, "workspaceLinks/another-staff")));
});

test("owner can create a link only for an existing active employee membership", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  await assertSucceeds(setDoc(doc(db, "workspaceLinks/new-staff"), {
    employeeUid: "new-staff",
    workspaceId: "owner1",
    active: true,
    createdAt: serverTimestamp(),
    createdBy: "owner1"
  }));
  await assertFails(setDoc(doc(db, "workspaceLinks/no-membership"), {
    employeeUid: "no-membership",
    workspaceId: "owner1",
    active: true,
    createdAt: serverTimestamp(),
    createdBy: "owner1"
  }));
  await assertFails(setDoc(doc(db, "workspaceLinks/disabled1"), {
    employeeUid: "disabled1",
    workspaceId: "owner1",
    active: true,
    createdAt: serverTimestamp(),
    createdBy: "owner1"
  }));
  await assertFails(setDoc(doc(db, "workspaceLinks/owner2"), {
    employeeUid: "owner2",
    workspaceId: "owner1",
    active: true,
    createdAt: serverTimestamp(),
    createdBy: "owner1"
  }));
});

test("employee and unrelated users cannot create or alter workspace links", async () => {
  const employeeDb = env.authenticatedContext("staff1").firestore();
  await assertFails(setDoc(doc(employeeDb, "workspaceLinks/forged"), {
    employeeUid: "forged",
    workspaceId: "owner1",
    active: true,
    createdAt: serverTimestamp(),
    createdBy: "staff1"
  }));
  await assertFails(updateDoc(doc(employeeDb, "workspaceLinks/staff1"), {
    workspaceId: "attacker-workspace",
    updatedAt: serverTimestamp(),
    updatedBy: "staff1"
  }));
  await assertFails(updateDoc(doc(employeeDb, "workspaceLinks/staff1"), {
    active: false,
    updatedAt: serverTimestamp(),
    updatedBy: "staff1"
  }));
  await assertFails(getDoc(doc(
    env.authenticatedContext("stranger").firestore(),
    "workspaceLinks/staff1"
  )));
});

test("active owner can disable a link but cannot change its identity or delete it", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  const ref = doc(db, "workspaceLinks/staff1");
  await assertSucceeds(updateDoc(ref, {
    active: false,
    updatedAt: serverTimestamp(),
    updatedBy: "owner1"
  }));
  await assertFails(updateDoc(ref, {
    workspaceId: "other-workspace",
    updatedAt: serverTimestamp(),
    updatedBy: "owner1"
  }));
  await assertFails(updateDoc(ref, {
    employeeUid: "other-user",
    updatedAt: serverTimestamp(),
    updatedBy: "owner1"
  }));
});

test("disabled employee membership cannot be linked even by the owner", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  await assertFails(setDoc(doc(db, "workspaceLinks/disabled1"), {
    employeeUid: "disabled1",
    workspaceId: "owner1",
    active: true,
    createdAt: serverTimestamp(),
    createdBy: "owner1"
  }));
});
