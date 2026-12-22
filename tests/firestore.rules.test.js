const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, deleteDoc } = require("firebase/firestore");

const PROJECT_ID = "demo-khushfa-permissions";
let env;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8")
    }
  });

  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "workspaces/ws1/members/owner1"), {
      role: "owner",
      active: true
    });
    await setDoc(doc(db, "workspaces/ws1/members/employee1"), {
      role: "employee",
      active: true
    });
    await setDoc(doc(db, "workspaces/ws1/members/disabled1"), {
      role: "employee",
      active: false
    });
    await setDoc(doc(db, "workspaces/ws1/inventory/item1"), {
      name: "Fabric sample",
      quantity: 5
    });
    await setDoc(doc(db, "workspaces/ws1/sales/invoice1"), {
      number: "S-001",
      total: 100
    });
    await setDoc(doc(db, "users/owner1/sal/private-sale"), {
      d: JSON.stringify({ total: 100, cost: 60, profit: 40 })
    });
  });
});

test.after(async () => {
  if (env) await env.cleanup();
});

test("active owner can read and write workspace operational data", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/inventory/item1")));
  await assertSucceeds(setDoc(doc(db, "workspaces/ws1/inventory/item2"), {
    name: "New fabric",
    quantity: 2
  }));
});

test("active employee can read only their own membership, not workspace data", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/members/employee1")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/item1")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/sales/invoice1")));
  await assertFails(setDoc(doc(db, "workspaces/ws1/sales/invoice2"), {
    number: "S-002",
    total: 50
  }));
  await assertFails(updateDoc(doc(db, "workspaces/ws1/sales/invoice1"), {
    total: 1
  }));
  await assertFails(deleteDoc(doc(db, "workspaces/ws1/sales/invoice1")));
});

test("employee cannot read the owner's legacy private data", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(getDoc(doc(db, "users/owner1/sal/private-sale")));
});

test("disabled employee cannot access workspace or membership administration", async () => {
  const db = env.authenticatedContext("disabled1").firestore();
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/members/disabled1")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/item1")));
  await assertFails(setDoc(doc(db, "workspaces/ws1/inventory/item3"), {
    name: "Blocked",
    quantity: 1
  }));
});

test("unauthenticated users cannot read workspace or legacy data", async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/item1")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/members/owner1")));
  await assertFails(getDoc(doc(db, "users/owner1/sal/private-sale")));
});
