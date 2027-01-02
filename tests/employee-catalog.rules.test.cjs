"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  initializeTestEnvironment, assertSucceeds, assertFails
} = require("@firebase/rules-unit-testing");
const {
  doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp
} = require("firebase/firestore");

const PROJECT_ID = "demo-khushfa-employee-catalog";
let env;

function roll(rollId, overrides = {}) {
  return {
    catalogId: "material-1__" + rollId,
    materialId: "material-1",
    materialName: "بالمن رقم 1",
    groupName: "بالمن",
    materialNumber: "1",
    rollId,
    rollLabel: "رول 15",
    availableQuantity: 15,
    unit: "m",
    warehouseNumber: 1,
    wholesalePrice: 12.5,
    retailPrice: 15,
    active: true,
    updatedAt: serverTimestamp(),
    ...overrides
  };
}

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
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "workspaces/ws1/members/owner1"), { role: "owner", active: true });
    await setDoc(doc(db, "workspaces/ws1/members/employee1"), { role: "employee", active: true });
    await setDoc(doc(db, "workspaces/ws1/members/disabled1"), { role: "employee", active: false });
    await setDoc(doc(db, "workspaces/ws1/employeeCatalog/material-1__roll-01"), roll("roll-01", {
      updatedAt: new Date("2026-12-26T08:00:00Z")
    }));
    await setDoc(doc(db, "workspaces/ws1/employeeCatalogMeta/current"), {
      activeGeneration: 1, activeGenerationId: "1", rowCount: 1,
      updatedAt: new Date("2026-12-26T08:00:00Z"), updatedBy: "owner1"
    });
    await setDoc(doc(db, "workspaces/ws1/employeeCatalogGenerations/1/rolls/material-1__roll-01"), roll("roll-01", {
      updatedAt: new Date("2026-12-26T08:00:00Z")
    }));
    // Canonical legacy records remain private to the UID namespace.
    await setDoc(doc(db, "users/owner1/stk/material-1"), {
      d: JSON.stringify({ id: "material-1", buy: "4", ws: "12.5" }),
      u: 1,
      del: false
    });
    await setDoc(doc(db, "stores/store1/members/manager1"), {
      uid: "manager1", email: "manager@example.com", role: "manager", active: true
    });
    await setDoc(doc(db, "stores/store1/members/staff1"), {
      uid: "staff1", email: "staff@example.com", role: "employee", active: true
    });
    await setDoc(doc(db, "stores/store1/employeeCatalogMeta/current"), {
      activeGeneration: 1, activeGenerationId: "1", rowCount: 1,
      updatedAt: new Date("2026-12-26T08:00:00Z"), updatedBy: "manager1"
    });
    await setDoc(doc(db, "stores/store1/employeeCatalogGenerations/1/rolls/material-1__roll-01"),
      roll("roll-01", { updatedAt: new Date("2026-12-26T08:00:00Z") }));
  });
});

test.after(async () => { if (env) await env.cleanup(); });


test("employee reads only the generation selected by the atomic pointer", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const active = doc(db, "workspaces/ws1/employeeCatalogGenerations/1/rolls/material-1__roll-01");
  const stale = doc(db, "workspaces/ws1/employeeCatalogGenerations/0/rolls/material-1__roll-01");
  const meta = await assertSucceeds(getDoc(doc(db, "workspaces/ws1/employeeCatalogMeta/current")));
  assert.equal(meta.data().activeGenerationId, "1");
  await assertSucceeds(getDoc(active));
  await assertFails(getDoc(stale));
});

test("owner can atomically publish a new generation and switch its pointer", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  const batch = writeBatch(db);
  batch.set(doc(db, "workspaces/ws1/employeeCatalogGenerations/2/rolls/material-1__roll-02"),
    roll("roll-02", { warehouseNumber: 2, availableQuantity: 8 }));
  batch.set(doc(db, "workspaces/ws1/employeeCatalogMeta/current"), {
    activeGeneration: 2, activeGenerationId: "2", rowCount: 1,
    updatedAt: serverTimestamp(), updatedBy: "owner1"
  });
  await assertSucceeds(batch.commit());

  const employeeDb = env.authenticatedContext("employee1").firestore();
  await assertSucceeds(getDoc(doc(employeeDb, "workspaces/ws1/employeeCatalogGenerations/2/rolls/material-1__roll-02")));
  await assertFails(getDoc(doc(employeeDb, "workspaces/ws1/employeeCatalogGenerations/1/rolls/material-1__roll-01")));
});

test("generation pointer rejects malformed metadata and employee writes", async () => {
  const employeeDb = env.authenticatedContext("employee1").firestore();
  await assertFails(updateDoc(doc(employeeDb, "workspaces/ws1/employeeCatalogMeta/current"), {
    activeGeneration: 99, activeGenerationId: "99"
  }));
  const ownerDb = env.authenticatedContext("owner1").firestore();
  await assertFails(setDoc(doc(ownerDb, "workspaces/ws1/employeeCatalogMeta/current"), {
    activeGeneration: 3, activeGenerationId: "wrong", rowCount: 1,
    updatedAt: serverTimestamp(), updatedBy: "owner1"
  }));
});

test("active employee can read the non-financial roll projection", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const snap = await assertSucceeds(getDoc(doc(db, "workspaces/ws1/employeeCatalog/material-1__roll-01")));
  assert.equal(snap.data().materialName, "بالمن رقم 1");
  assert.equal(snap.data().availableQuantity, 15);
  assert.equal(snap.data().wholesalePrice, 12.5);
  assert.equal(snap.data().retailPrice, 15);
  assert.equal("buyPrice" in snap.data(), false);
  assert.equal("cost" in snap.data(), false);
  assert.equal("profit" in snap.data(), false);
  await assertSucceeds(getDocs(collection(db, "workspaces/ws1/employeeCatalog")));
});

test("owner can create and refresh a valid roll projection", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  const ref = doc(db, "workspaces/ws1/employeeCatalog/material-1__roll-02");
  await assertSucceeds(setDoc(ref, roll("roll-02", { warehouseNumber: 2, availableQuantity: 8 })));
  await assertSucceeds(updateDoc(ref, {
    availableQuantity: 7,
    updatedAt: serverTimestamp()
  }));
});

test("employee cannot create, edit, or delete projection documents", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(setDoc(
    doc(db, "workspaces/ws1/employeeCatalog/material-1__forged-roll"),
    roll("forged-roll")
  ));
  await assertFails(updateDoc(
    doc(db, "workspaces/ws1/employeeCatalog/material-1__roll-01"),
    { availableQuantity: 999, updatedAt: serverTimestamp() }
  ));
  await assertFails(deleteDoc(doc(db, "workspaces/ws1/employeeCatalog/material-1__roll-01")));
});

test("owner projection writes reject private financial and unknown fields", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  for (const field of ["buyPrice", "cost", "profit", "margin", "purchaseCost", "ownerUid"]) {
    const payload = roll("bad-" + field, { [field]: 100 });
    await assertFails(setDoc(
      doc(db, "workspaces/ws1/employeeCatalog", payload.catalogId),
      payload
    ));
  }
});

test("projection rejects invalid stock, warehouse, sale price, unit, and identity", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  const invalid = [
    { documentId: "material-1__bad-qty", payload: roll("bad-qty", { availableQuantity: -1 }) },
    { documentId: "material-1__bad-wh", payload: roll("bad-wh", { warehouseNumber: 4 }) },
    { documentId: "material-1__bad-price", payload: roll("bad-price", { wholesalePrice: 0 }) },
    { documentId: "material-1__bad-unit", payload: roll("bad-unit", { unit: "yard" }) },
    // Keep the document ID distinct from the payload rollId to test identity binding.
    { documentId: "wrong-document-id", payload: roll("different-id") }
  ];
  for (const item of invalid) {
    await assertFails(setDoc(
      doc(db, "workspaces/ws1/employeeCatalog", item.documentId),
      item.payload
    ));
  }
});

test("disabled, unrelated, and anonymous users cannot read the projection", async () => {
  const ref = "workspaces/ws1/employeeCatalog/material-1__roll-01";
  await assertFails(getDoc(doc(env.authenticatedContext("disabled1").firestore(), ref)));
  await assertFails(getDoc(doc(env.authenticatedContext("stranger").firestore(), ref)));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), ref)));
});


test("employee cannot read the owner's private legacy inventory namespace", async () => {
  const employeeDb = env.authenticatedContext("employee1").firestore();
  const ownerDb = env.authenticatedContext("owner1").firestore();
  const ownerStock = doc(employeeDb, "users/owner1/stk/material-1");
  await assertFails(getDoc(ownerStock));
  const ownStock = doc(ownerDb, "users/owner1/stk/material-1");
  const ownerSnap = await assertSucceeds(getDoc(ownStock));
  assert.equal(JSON.parse(ownerSnap.data().d).buy, "4");
});

test("owner can delete a projection entry", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  await assertSucceeds(deleteDoc(doc(db, "workspaces/ws1/employeeCatalog/material-1__roll-01")));
});


test("stores-based verified employee reads only the active non-financial catalog generation", async () => {
  const employeeDb = env.authenticatedContext("staff1", {
    email: "staff@example.com", email_verified: true
  }).firestore();
  const meta = await assertSucceeds(getDoc(doc(employeeDb, "stores/store1/employeeCatalogMeta/current")));
  assert.equal(meta.data().activeGenerationId, "1");
  const active = await assertSucceeds(getDoc(doc(employeeDb,
    "stores/store1/employeeCatalogGenerations/1/rolls/material-1__roll-01")));
  assert.equal(active.data().availableQuantity, 15);
  assert.equal("buyPrice" in active.data(), false);
  await assertFails(getDoc(doc(employeeDb,
    "stores/store1/employeeCatalogGenerations/0/rolls/material-1__roll-01")));
});

test("stores-based manager alone can publish a new catalog generation", async () => {
  const managerDb = env.authenticatedContext("manager1", {
    email: "manager@example.com", email_verified: true
  }).firestore();
  const batch = writeBatch(managerDb);
  batch.set(doc(managerDb, "stores/store1/employeeCatalogGenerations/2/rolls/material-1__roll-02"),
    roll("roll-02", { warehouseNumber: 2, availableQuantity: 8 }));
  batch.set(doc(managerDb, "stores/store1/employeeCatalogMeta/current"), {
    activeGeneration: 2, activeGenerationId: "2", rowCount: 1,
    updatedAt: serverTimestamp(), updatedBy: "manager1"
  });
  await assertSucceeds(batch.commit());
  const employeeDb = env.authenticatedContext("staff1", {
    email: "staff@example.com", email_verified: true
  }).firestore();
  await assertSucceeds(getDoc(doc(employeeDb,
    "stores/store1/employeeCatalogGenerations/2/rolls/material-1__roll-02")));
});


test("stores catalog generations are immutable and the active pointer advances exactly one generation", async () => {
  // Earlier tests publish generation 2; reset this fixture so the skipped-generation
  // assertion always tests 1 -> 3 rather than accidentally testing 2 -> 3.
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await deleteDoc(doc(db, "stores/store1/employeeCatalogGenerations/2/rolls/material-1__roll-02"));
    await deleteDoc(doc(db, "stores/store1/employeeCatalogGenerations/3/rolls/material-1__roll-03"));
    await setDoc(doc(db, "stores/store1/employeeCatalogMeta/current"), {
      activeGeneration: 1, activeGenerationId: "1", rowCount: 1,
      updatedAt: new Date("2026-12-26T08:00:00Z"), updatedBy: "manager1"
    });
  });
  const managerDb = env.authenticatedContext("manager1", {
    email: "manager@example.com", email_verified: true
  }).firestore();
  const activeRoll = doc(managerDb,
    "stores/store1/employeeCatalogGenerations/1/rolls/material-1__roll-01");
  await assertFails(updateDoc(activeRoll, { availableQuantity: 14 }));

  const employeeDb = env.authenticatedContext("staff1", {
    email: "staff@example.com", email_verified: true
  }).firestore();
  await assertFails(setDoc(doc(employeeDb,
    "stores/store1/employeeCatalogGenerations/2/rolls/material-1__forged"),
    roll("forged")));

  const skipped = writeBatch(managerDb);
  skipped.set(doc(managerDb,
    "stores/store1/employeeCatalogGenerations/3/rolls/material-1__roll-03"),
    roll("roll-03"));
  skipped.set(doc(managerDb, "stores/store1/employeeCatalogMeta/current"), {
    activeGeneration: 3, activeGenerationId: "3", rowCount: 1,
    updatedAt: serverTimestamp(), updatedBy: "manager1"
  });
  await assertFails(skipped.commit());

  const validNext = writeBatch(managerDb);
  validNext.set(doc(managerDb,
    "stores/store1/employeeCatalogGenerations/2/rolls/material-1__roll-02"),
    roll("roll-02", { warehouseNumber: 2 }));
  validNext.set(doc(managerDb, "stores/store1/employeeCatalogMeta/current"), {
    activeGeneration: 2, activeGenerationId: "2", rowCount: 1,
    updatedAt: serverTimestamp(), updatedBy: "manager1"
  });
  await assertSucceeds(validNext.commit());

  await assertFails(setDoc(doc(managerDb,
    "stores/store1/employeeCatalogGenerations/2/rolls/material-1__late-row"),
    roll("late-row")));
  await assertFails(updateDoc(doc(managerDb, "stores/store1/employeeCatalogMeta/current"), {
    activeGeneration: 1, activeGenerationId: "1", rowCount: 1,
    updatedAt: serverTimestamp(), updatedBy: "manager1"
  }));
});
