const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} = require("@firebase/rules-unit-testing");
const {
  doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp
} = require("firebase/firestore");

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
    await setDoc(doc(db, "workspaces/ws1/members/owner1"), { role: "owner", active: true });
    await setDoc(doc(db, "workspaces/ws1/members/employee1"), { role: "employee", active: true });
    await setDoc(doc(db, "workspaces/ws1/members/disabled1"), { role: "employee", active: false });

    await setDoc(doc(db, "workspaces/ws1/inventory/item1"), {
      name: "Fabric sample", groupId: "curtains", sku: "F-1"
    });
    await setDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
      name: "Roll 1", warehouse: "1", quantity: 5, updatedBy: "owner1"
    });
    await setDoc(doc(db, "workspaces/ws1/sales/invoice1"), {
      saleNo: "S-001", total: 100, cost: 60, profit: 40
    });
    await setDoc(doc(db, "users/owner1/sal/private-sale"), {
      d: JSON.stringify({ total: 100, cost: 60, profit: 40 })
    });
  });
});

test.after(async () => {
  if (env) await env.cleanup();
});

test("active owner retains full workspace access", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/inventory/item1")));
  await assertSucceeds(setDoc(doc(db, "workspaces/ws1/inventory/item2"), {
    name: "New fabric", groupId: "upholstery"
  }));
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/sales/invoice1")));
});

test("active employee reads only allowlisted item and roll projections", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/members/employee1")));
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/inventory/item1")));
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1")));

  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "workspaces/ws1/inventory/unsafe"), {
      name: "Unsafe", groupId: "g", buy: 12
    });
    await setDoc(doc(context.firestore(), "workspaces/ws1/inventory/unsafe/rolls/r1"), {
      name: "Unsafe roll", warehouse: "1", quantity: 2, buy: 4
    });
  });
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/unsafe")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/unsafe/rolls/r1")));
});

test("employee can change only roll quantity, not identity or financial fields", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertSucceeds(updateDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
    quantity: 4, updatedBy: "employee1", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
    buy: 2, quantity: 4, updatedBy: "employee1"
  }));
  await assertFails(updateDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
    name: "Renamed", quantity: 4, updatedBy: "employee1"
  }));
  await assertFails(updateDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
    quantity: -1, updatedBy: "employee1"
  }));
});

test("employee can append attributable stock events but cannot read or change them", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const event = doc(db, "workspaces/ws1/stockEvents/event1");
  await assertSucceeds(setDoc(event, {
    itemId: "item1", rollId: "roll1", kind: "sale",
    quantityDelta: -1, occurredAt: serverTimestamp(), actorUid: "employee1",
    note: "sale"
  }));
  await assertFails(getDoc(event));
  await assertFails(updateDoc(event, { quantityDelta: -2 }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/stockEvents/forged"), {
    itemId: "item1", rollId: "roll1", kind: "sale",
    quantityDelta: -1, occurredAt: serverTimestamp(), actorUid: "someone-else"
  }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/stockEvents/cost-leak"), {
    itemId: "item1", rollId: "roll1", kind: "sale",
    quantityDelta: -1, occurredAt: serverTimestamp(), actorUid: "employee1",
    cost: 99
  }));
});

test("employee can create sales and lines but cannot read, edit, or delete saved sales", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const sale = doc(db, "workspaces/ws1/sales/new-sale");
  await assertSucceeds(setDoc(sale, {
    saleNo: "S-002", date: "2026-12-22", kind: "retail",
    paymentType: "cash", total: 50, actorUid: "employee1",
    createdAt: serverTimestamp(), customerName: "Walk-in"
  }));
  await assertSucceeds(setDoc(doc(sale, "lines", "line1"), {
    itemId: "item1", rollId: "roll1", itemName: "Fabric sample",
    quantity: 2, unitPrice: 25, lineTotal: 50, actorUid: "employee1"
  }));
  await assertFails(getDoc(sale));
  await assertFails(updateDoc(sale, { total: 1 }));
  await assertFails(deleteDoc(sale));
  await assertFails(setDoc(doc(db, "workspaces/ws1/sales/bad-sale"), {
    saleNo: "S-003", date: "2026-12-22", kind: "retail",
    paymentType: "cash", total: 50, cost: 10, actorUid: "employee1",
    createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(sale, "lines", "bad-line"), {
    itemId: "item1", rollId: "roll1", itemName: "Fabric sample",
    quantity: 2, unitPrice: 25, lineTotal: 50, cost: 10, actorUid: "employee1"
  }));
});

test("employee can submit purchase intake but cannot read it afterwards", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const purchase = doc(db, "workspaces/ws1/purchaseIntake/p1");
  await assertSucceeds(setDoc(purchase, {
    invoiceNo: "P-001", supplier: "Supplier", date: "2026-12-22",
    actorUid: "employee1", createdAt: serverTimestamp()
  }));
  await assertSucceeds(setDoc(doc(purchase, "lines", "l1"), {
    itemName: "Fabric", quantity: 10, unitCost: 2,
    warehouse: "1", actorUid: "employee1"
  }));
  await assertFails(getDoc(purchase));
  await assertFails(updateDoc(purchase, { supplier: "Changed" }));
  await assertFails(deleteDoc(purchase));
});

test("employee cannot read owner finance, sales, or legacy private data", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(getDoc(doc(db, "workspaces/ws1/privateFinance/credit-balances")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/sales/invoice1")));
  await assertFails(getDoc(doc(db, "users/owner1/sal/private-sale")));
});

test("disabled employee has no operational access", async () => {
  const db = env.authenticatedContext("disabled1").firestore();
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/members/disabled1")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/item1")));
  await assertFails(updateDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
    quantity: 3, updatedBy: "disabled1"
  }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/stockEvents/blocked"), {
    itemId: "item1", rollId: "roll1", kind: "in",
    quantityDelta: 1, occurredAt: serverTimestamp(), actorUid: "disabled1"
  }));
});

test("unauthenticated users cannot read workspace or legacy data", async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/item1")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/members/owner1")));
  await assertFails(getDoc(doc(db, "users/owner1/sal/private-sale")));
});
