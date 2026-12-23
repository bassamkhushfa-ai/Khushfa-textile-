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
  doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp,
  runTransaction, collection, getDocs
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
    await setDoc(doc(db, "workspaces/ws1/members/employee2"), { role: "employee", active: true });
    await setDoc(doc(db, "workspaces/ws1/members/disabled1"), { role: "employee", active: false });

    await setDoc(doc(db, "workspaces/ws1/inventory/item1"), {
      name: "Fabric sample", groupId: "curtains", sku: "F-1"
    });
    await setDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
      name: "Roll 1", warehouse: "1", quantity: 5, updatedBy: "owner1"
    });
    await setDoc(doc(db, "workspaces/ws1/inventory/item2"), {
      name: "Upholstery sample", groupId: "upholstery", sku: "U-1"
    });
    await setDoc(doc(db, "workspaces/ws1/inventory/item2/rolls/roll2"), {
      name: "Roll 2", warehouse: "1", quantity: 5, updatedBy: "owner1"
    });
    await setDoc(doc(db, "workspaces/ws1/sales/invoice1"), {
      saleNo: "S-001", total: 100, cost: 60, profit: 40
    });
    await setDoc(doc(db, "users/owner1/sal/private-sale"), {
      d: JSON.stringify({ total: 100, cost: 60, profit: 40 })
    });
    await setDoc(doc(db, "workspaces/ws1/inventory/unsafe"), {
      name: "Unsafe", groupId: "g", buy: 12
    });
    await setDoc(doc(db, "workspaces/ws1/inventory/unsafe/rolls/r1"), {
      name: "Unsafe roll", warehouse: "1", quantity: 2, buy: 4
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
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/unsafe")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/unsafe/rolls/r1")));
});

test("workspace catch-all remains owner-only for unmodeled collections", async () => {
  const employeeDb = env.authenticatedContext("employee1").firestore();
  const ownerDb = env.authenticatedContext("owner1").firestore();
  const ref = "workspaces/ws1/auditArchive/record1";
  await assertFails(setDoc(doc(employeeDb, ref), { value: "employee" }));
  await assertSucceeds(setDoc(doc(ownerDb, ref), { value: "owner" }));
});

test("employee stock change and immutable event must commit atomically", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const rollRef = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
  const eventRef = doc(db, "workspaces/ws1/stockEvents/event-in-1");
  await assertSucceeds(runTransaction(db, async (tx) => {
    const [rollSnap, eventSnap] = await Promise.all([tx.get(rollRef), tx.get(eventRef)]);
    assert.equal(eventSnap.exists(), false);
    const previous = rollSnap.data().quantity;
    tx.update(rollRef, {
      quantity: previous + 3,
      updatedBy: "employee1",
      updatedAt: serverTimestamp(),
      lastEventId: "event-in-1"
    });
    tx.set(eventRef, {
      itemId: "item1", rollId: "roll1", kind: "in",
      quantityDelta: 3, occurredAt: serverTimestamp(), actorUid: "employee1",
      note: "New roll"
    });
  }));
  const updated = await getDoc(rollRef);
  assert.equal(updated.data().quantity, 8);
  await assertSucceeds(getDoc(eventRef));
  await assertFails(getDocs(collection(db, "workspaces/ws1/stockEvents")));
  await assertFails(runTransaction(db, async (tx) => {
    const current = await tx.get(rollRef);
    tx.update(rollRef, {
      quantity: current.data().quantity + 1,
      updatedBy: "employee1", updatedAt: serverTimestamp(), lastEventId: "event-in-1"
    });
  }));
});

test("employee cannot update a roll without its matching event", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(updateDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
    quantity: 4, updatedBy: "employee1", updatedAt: serverTimestamp(), lastEventId: "missing-event"
  }));
});

test("employee cannot create a standalone, mismatched, or forged stock event", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const eventRef = doc(db, "workspaces/ws1/stockEvents/standalone");
  await assertFails(setDoc(eventRef, {
    itemId: "item1", rollId: "roll1", kind: "sale",
    quantityDelta: -1, occurredAt: serverTimestamp(), actorUid: "employee1"
  }));
  await assertFails(runTransaction(db, async (tx) => {
    const rollRef = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
    const mismatchRef = doc(db, "workspaces/ws1/stockEvents/mismatch");
    const snap = await tx.get(rollRef);
    tx.update(rollRef, {
      quantity: snap.data().quantity + 2,
      updatedBy: "employee1", updatedAt: serverTimestamp(), lastEventId: "mismatch"
    });
    tx.set(mismatchRef, {
      itemId: "item1", rollId: "roll1", kind: "in",
      quantityDelta: 1, occurredAt: serverTimestamp(), actorUid: "employee1"
    });
  }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/stockEvents/forged"), {
    itemId: "item1", rollId: "roll1", kind: "in",
    quantityDelta: 1, occurredAt: serverTimestamp(), actorUid: "someone-else"
  }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/stockEvents/cost-leak"), {
    itemId: "item1", rollId: "roll1", kind: "in",
    quantityDelta: 1, occurredAt: serverTimestamp(), actorUid: "employee1", cost: 99
  }));
});

test("employee cannot use stock receipts to bypass the blocked sales workflow", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(runTransaction(db, async (tx) => {
    const rollRef = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
    const eventRef = doc(db, "workspaces/ws1/stockEvents/unaudited-sale");
    const snap = await tx.get(rollRef);
    tx.update(rollRef, {
      quantity: snap.data().quantity - 1,
      updatedBy: "employee1", updatedAt: serverTimestamp(), lastEventId: "unaudited-sale"
    });
    tx.set(eventRef, {
      itemId: "item1", rollId: "roll1", kind: "sale",
      quantityDelta: -1, occurredAt: serverTimestamp(), actorUid: "employee1"
    });
  }));
});

test("employee cannot change roll metadata or add cost fields", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(updateDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
    name: "Renamed"
  }));
  await assertFails(updateDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
    buy: 2, quantity: 4, updatedBy: "employee1", updatedAt: serverTimestamp(),
    lastEventId: "bad"
  }));
});

test("employee fully-paid sale commits four lines, two roll deductions, events and receipt atomically", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const sale = doc(db, "workspaces/ws1/sales/sale-employee-1");
  const receipt = doc(db, "workspaces/ws1/operationReceipts/sale-op-1");
  const roll1 = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
  const roll2 = doc(db, "workspaces/ws1/inventory/item2/rolls/roll2");
  const event = doc(db, "workspaces/ws1/stockEvents/sale-event-1");

  await assertSucceeds(runTransaction(db, async (tx) => {
    const [receiptSnap, roll1Snap, roll2Snap, eventSnap] = await Promise.all([
      tx.get(receipt), tx.get(roll1), tx.get(roll2), tx.get(event)
    ]);
    assert.equal(receiptSnap.exists(), false);
    assert.equal(eventSnap.exists(), false);
    tx.set(sale, {
      saleNo: "S-EMP-001", date: "2026-12-22", kind: "rt",
      customerName: "Walk-in", customerPhone: "", note: "",
      gross: 45, discount: 0, paid: 45, total: 45,
      actorUid: "employee1", createdAt: serverTimestamp(),
      operationId: "sale-op-1", payloadHash: "sale-hash-1",
      lineCount: 4, eventIds: ["sale-event-1"],
      lines: [
        { lineId: "line1", itemName: "Fabric sample", quantity: 2, unitPrice: 10, lineTotal: 20,
          external: false, itemId: "item1", rollId: "roll1", eventId: "sale-event-1" },
        { lineId: "line2", itemName: "Fabric sample", quantity: 1, unitPrice: 10, lineTotal: 10,
          external: false, itemId: "item1", rollId: "roll1", eventId: "sale-event-1" },
        { lineId: "line3", itemName: "Upholstery", quantity: 1, unitPrice: 10, lineTotal: 10,
          external: false, itemId: "item2", rollId: "roll2", eventId: "sale-event-1" },
        { lineId: "line4", itemName: "External accessory", quantity: 1, unitPrice: 5, lineTotal: 5,
          external: true }
      ]
    });
    tx.update(roll1, {
      quantity: roll1Snap.data().quantity - 3,
      updatedBy: "employee1", updatedAt: serverTimestamp(), lastEventId: "sale-event-1"
    });
    tx.update(roll2, {
      quantity: roll2Snap.data().quantity - 1,
      updatedBy: "employee1", updatedAt: serverTimestamp(), lastEventId: "sale-event-1"
    });
    tx.set(event, {
      kind: "sale", occurredAt: serverTimestamp(), actorUid: "employee1",
      saleId: "sale-employee-1", operationId: "sale-op-1",
      changes: [
        { itemId: "item1", rollId: "roll1", quantityDelta: -3 },
        { itemId: "item2", rollId: "roll2", quantityDelta: -1 }
      ]
    });
    tx.set(receipt, {
      operationId: "sale-op-1", saleId: "sale-employee-1",
      actorUid: "employee1", payloadHash: "sale-hash-1",
      createdAt: serverTimestamp(), lineCount: 4
    });
  }));

  assert.equal((await getDoc(roll1)).data().quantity, 2);
  assert.equal((await getDoc(roll2)).data().quantity, 4);
  await assertSucceeds(getDoc(event));
  await assertSucceeds(getDoc(receipt));
  await assertFails(getDoc(sale));
  await assertFails(getDoc(doc(sale, "lines", "line1")));
  await assertFails(getDocs(collection(db, "workspaces/ws1/stockEvents")));
  await assertFails(updateDoc(sale, { total: 1 }));
  await assertFails(deleteDoc(sale));

  const ownerDb = env.authenticatedContext("owner1").firestore();
  const ownerSale = await getDoc(doc(ownerDb, "workspaces/ws1/sales/sale-employee-1"));
  assert.equal(ownerSale.data().lines.length, 4);
});

test("employee sale rejects partial payment and any private cost or profit fields", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(setDoc(doc(db, "workspaces/ws1/sales/partial-sale"), {
    saleNo: "S-PARTIAL", date: "2026-12-22", kind: "rt",
    customerName: "Walk-in", customerPhone: "", note: "",
    gross: 50, discount: 0, paid: 20, total: 50,
    actorUid: "employee1", createdAt: serverTimestamp(),
    operationId: "partial-op", payloadHash: "partial-hash",
    lineCount: 1, lineIds: ["external-line"], eventIds: []
  }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/sales/private-field-sale"), {
    saleNo: "S-COST", date: "2026-12-22", kind: "rt",
    customerName: "Walk-in", customerPhone: "", note: "",
    gross: 50, discount: 0, paid: 50, total: 50, cost: 10, profit: 40,
    actorUid: "employee1", createdAt: serverTimestamp(),
    operationId: "private-op", payloadHash: "private-hash",
    lineCount: 1, lineIds: ["external-line"], eventIds: []
  }));
});

test("employee purchase invoice, cost lines and stock receipt must commit atomically", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const purchase = doc(db, "workspaces/ws1/purchaseIntake/p1");
  const roll = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
  const event = doc(db, "workspaces/ws1/stockEvents/purchase-event-1");
  const line = doc(purchase, "lines", "line1");

  await assertFails(setDoc(purchase, {
    invoiceNo: "P-001", supplier: "Supplier", date: "2026-12-22",
    actorUid: "employee1", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/stockEvents/unlinked-purchase"), {
    itemId: "item1", rollId: "roll1", kind: "purchase",
    quantityDelta: 1, occurredAt: serverTimestamp(), actorUid: "employee1",
    purchaseId: "missing-purchase", lineIds: ["line1"]
  }));
  await assertSucceeds(runTransaction(db, async (tx) => {
    const [rollSnap, eventSnap] = await Promise.all([tx.get(roll), tx.get(event)]);
    assert.equal(eventSnap.exists(), false);
    tx.set(purchase, {
      invoiceNo: "P-001", supplier: "Supplier", date: "2026-12-22",
      note: "", actorUid: "employee1", createdAt: serverTimestamp(),
      operationId: "purchase-op-1", payloadHash: "hash-1",
      lineIds: ["line1"], eventIds: ["purchase-event-1"], lineCount: 1
    });
    tx.set(line, {
      itemId: "item1", rollId: "roll1", itemName: "Fabric",
      quantity: 10, unitCost: 2, warehouse: "1",
      actorUid: "employee1", eventId: "purchase-event-1"
    });
    tx.update(roll, {
      quantity: rollSnap.data().quantity + 10,
      updatedBy: "employee1", updatedAt: serverTimestamp(),
      lastEventId: "purchase-event-1"
    });
    tx.set(event, {
      itemId: "item1", rollId: "roll1", kind: "purchase",
      quantityDelta: 10, occurredAt: serverTimestamp(), actorUid: "employee1",
      purchaseId: "p1", lineIds: ["line1"]
    });
    tx.set(doc(db, "workspaces/ws1/operationReceipts/purchase-op-1"), {
      operationId: "purchase-op-1", purchaseId: "p1",
      actorUid: "employee1", payloadHash: "hash-1",
      createdAt: serverTimestamp(), lineCount: 1
    });
  }));
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/operationReceipts/purchase-op-1")));
  await assertFails(getDoc(doc(env.authenticatedContext("employee2").firestore(), "workspaces/ws1/operationReceipts/purchase-op-1")));
  await assertFails(getDoc(purchase));
  await assertFails(getDoc(line));
  await assertSucceeds(getDoc(event)); // Own event is visible for safe transaction retry checks.
  await assertFails(getDocs(collection(db, "workspaces/ws1/stockEvents")));
  await assertFails(updateDoc(purchase, { supplier: "Changed" }));
  await assertFails(deleteDoc(purchase));
  const ownerDb = env.authenticatedContext("owner1").firestore();
  await assertSucceeds(getDoc(doc(ownerDb, "workspaces/ws1/purchaseIntake/p1")));
  await assertSucceeds(getDoc(doc(ownerDb, "workspaces/ws1/purchaseIntake/p1/lines/line1")));
  await assertSucceeds(getDoc(doc(ownerDb, "workspaces/ws1/stockEvents/purchase-event-1")));
  await assertSucceeds(getDoc(doc(ownerDb, "workspaces/ws1/operationReceipts/purchase-op-1")));
});


test("employee cannot commit a purchase invoice with a missing declared line", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const purchase = doc(db, "workspaces/ws1/purchaseIntake/incomplete-purchase");
  const roll = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
  const event = doc(db, "workspaces/ws1/stockEvents/incomplete-event");
  const line = doc(purchase, "lines", "line1");
  await assertFails(runTransaction(db, async (tx) => {
    const rollSnap = await tx.get(roll);
    tx.set(purchase, {
      invoiceNo: "P-INCOMPLETE", supplier: "Supplier", date: "2026-12-22",
      note: "", actorUid: "employee1", createdAt: serverTimestamp(),
      operationId: "incomplete-op", payloadHash: "hash-incomplete",
      lineIds: ["line1", "line2"], eventIds: ["incomplete-event"], lineCount: 2
    });
    tx.set(line, {
      itemId: "item1", rollId: "roll1", itemName: "Fabric", quantity: 1,
      unitCost: 2, warehouse: "1", actorUid: "employee1", eventId: "incomplete-event"
    });
    tx.update(roll, {
      quantity: rollSnap.data().quantity + 1, updatedBy: "employee1",
      updatedAt: serverTimestamp(), lastEventId: "incomplete-event"
    });
    tx.set(event, {
      itemId: "item1", rollId: "roll1", kind: "purchase", quantityDelta: 1,
      occurredAt: serverTimestamp(), actorUid: "employee1",
      purchaseId: "incomplete-purchase", lineIds: ["line1"]
    });
    tx.set(doc(db, "workspaces/ws1/operationReceipts/incomplete-op"), {
      operationId: "incomplete-op", purchaseId: "incomplete-purchase",
      actorUid: "employee1", payloadHash: "hash-incomplete",
      createdAt: serverTimestamp(), lineCount: 2
    });
  }));
});

test("employee cannot read another employee's event, owner finance, sales, or legacy private data", async () => {
  const db = env.authenticatedContext("employee2").firestore();
  await assertFails(getDoc(doc(db, "workspaces/ws1/stockEvents/event-in-1")));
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
});

test("unauthenticated users cannot read workspace or legacy data", async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, "workspaces/ws1/inventory/item1")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/members/owner1")));
  await assertFails(getDoc(doc(db, "users/owner1/sal/private-sale")));
});

test("owner can create and disable employee memberships but cannot grant owner role", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  const memberRef = doc(db, "workspaces/ws1/members/new-employee");
  await assertSucceeds(setDoc(memberRef, {
    role: "employee", active: true, email: "staff@example.com",
    createdAt: serverTimestamp(), createdBy: "owner1"
  }));
  await assertSucceeds(updateDoc(memberRef, {
    active: false, updatedAt: serverTimestamp(), updatedBy: "owner1"
  }));
  await assertFails(updateDoc(memberRef, {
    role: "owner", active: true, updatedAt: serverTimestamp(), updatedBy: "owner1"
  }));
  await assertFails(deleteDoc(memberRef));
  await assertFails(setDoc(doc(db, "workspaces/ws1/members/owner1"), {
    role: "employee", active: false, email: "owner@example.com",
    createdAt: serverTimestamp(), createdBy: "owner1"
  }));
});

test("employees cannot create or modify memberships", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(setDoc(doc(db, "workspaces/ws1/members/forged"), {
    role: "owner", active: true, email: "attacker@example.com",
    createdAt: serverTimestamp(), createdBy: "employee1"
  }));
  await assertFails(updateDoc(doc(db, "workspaces/ws1/members/employee1"), {
    active: false, updatedAt: serverTimestamp(), updatedBy: "employee1"
  }));
});


test("V2 employee sale commits one canonical invoice and all roll updates atomically", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const sale = doc(db, "workspaces/ws1/sales/sale-v2-employee-1");
  const receipt = doc(db, "workspaces/ws1/operationReceipts/sale-v2-op-1");
  const roll1 = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
  const roll2 = doc(db, "workspaces/ws1/inventory/item2/rolls/roll2");
  await assertSucceeds(runTransaction(db, async (tx) => {
    const [r1, r2] = await Promise.all([tx.get(roll1), tx.get(roll2)]);
    tx.set(sale, {
      schemaVersion: 2, saleNo: "S-V2-001", date: "2026-12-22", kind: "rt",
      customerName: "Walk-in", customerPhone: "", note: "",
      gross: 45, discount: 0, paid: 45, total: 45,
      actorUid: "employee1", createdAt: serverTimestamp(),
      operationId: "sale-v2-op-1", payloadHash: "v2-hash-1", lineCount: 4,
      lines: [
        {lineId:"v2-line1",itemName:"Fabric sample",quantity:2,unitPrice:10,lineTotal:20,external:false,itemId:"item1",rollId:"roll1"},
        {lineId:"v2-line2",itemName:"Fabric sample",quantity:1,unitPrice:10,lineTotal:10,external:false,itemId:"item1",rollId:"roll1"},
        {lineId:"v2-line3",itemName:"Upholstery",quantity:1,unitPrice:10,lineTotal:10,external:false,itemId:"item2",rollId:"roll2"},
        {lineId:"v2-line4",itemName:"External accessory",quantity:1,unitPrice:5,lineTotal:5,external:true}
      ],
      stockChanges: [
        {itemId:"item1",rollId:"roll1",quantityDelta:-3},
        {itemId:"item2",rollId:"roll2",quantityDelta:-1}
      ]
    });
    tx.update(roll1,{quantity:r1.data().quantity-3,updatedBy:"employee1",updatedAt:serverTimestamp(),lastOperationId:"sale-v2-employee-1"});
    tx.update(roll2,{quantity:r2.data().quantity-1,updatedBy:"employee1",updatedAt:serverTimestamp(),lastOperationId:"sale-v2-employee-1"});
    tx.set(receipt,{
      schemaVersion:2,operationId:"sale-v2-op-1",saleId:"sale-v2-employee-1",
      actorUid:"employee1",payloadHash:"v2-hash-1",
      createdAt:serverTimestamp(),lineCount:4
    });
  }));
  assert.equal((await getDoc(roll1)).data().quantity,2);
  assert.equal((await getDoc(roll2)).data().quantity,4);
  await assertFails(getDoc(sale));
  await assertSucceeds(getDoc(receipt));
  const ownerDb=env.authenticatedContext("owner1").firestore();
  const saved=await getDoc(doc(ownerDb,"workspaces/ws1/sales/sale-v2-employee-1"));
  assert.equal(saved.data().schemaVersion,2);
  assert.equal(saved.data().stockChanges.length,2);
});

test("V2 employee cannot create a sale without every declared roll update", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const sale = doc(db, "workspaces/ws1/sales/sale-v2-missing-roll");
  const receipt = doc(db, "workspaces/ws1/operationReceipts/sale-v2-missing-op");
  const roll1 = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
  const roll2 = doc(db, "workspaces/ws1/inventory/item2/rolls/roll2");
  const ownerDb=env.authenticatedContext("owner1").firestore();
  const beforeRoll1=await getDoc(doc(ownerDb,"workspaces/ws1/inventory/item1/rolls/roll1"));
  const beforeRoll2=await getDoc(doc(ownerDb,"workspaces/ws1/inventory/item2/rolls/roll2"));
  await assertFails(runTransaction(db, async (tx) => {
    const r1=await tx.get(roll1);
    tx.set(sale,{
      schemaVersion:2,saleNo:"S-V2-MISSING",date:"2026-12-22",kind:"rt",
      customerName:"Walk-in",customerPhone:"",note:"",
      gross:30,discount:0,paid:30,total:30,
      actorUid:"employee1",createdAt:serverTimestamp(),
      operationId:"sale-v2-missing-op",payloadHash:"v2-missing-hash",lineCount:2,
      lines:[
        {lineId:"missing-1",itemName:"Fabric sample",quantity:2,unitPrice:10,lineTotal:20,external:false,itemId:"item1",rollId:"roll1"},
        {lineId:"missing-2",itemName:"Upholstery",quantity:1,unitPrice:10,lineTotal:10,external:false,itemId:"item2",rollId:"roll2"}
      ],
      stockChanges:[
        {itemId:"item1",rollId:"roll1",quantityDelta:-2},
        {itemId:"item2",rollId:"roll2",quantityDelta:-1}
      ]
    });
    tx.update(roll1,{quantity:r1.data().quantity-2,updatedBy:"employee1",updatedAt:serverTimestamp(),lastOperationId:"sale-v2-missing-roll"});
    tx.set(receipt,{schemaVersion:2,operationId:"sale-v2-missing-op",saleId:"sale-v2-missing-roll",actorUid:"employee1",payloadHash:"v2-missing-hash",createdAt:serverTimestamp(),lineCount:2});
  }));
  const afterRoll1=await getDoc(doc(ownerDb,"workspaces/ws1/inventory/item1/rolls/roll1"));
  const afterRoll2=await getDoc(doc(ownerDb,"workspaces/ws1/inventory/item2/rolls/roll2"));
  assert.equal(afterRoll1.data().quantity,beforeRoll1.data().quantity);
  assert.equal(afterRoll2.data().quantity,beforeRoll2.data().quantity);
});

test("V2 employee cannot write undeclared roll changes or private invoice fields", async () => {
  const db=env.authenticatedContext("employee1").firestore();
  const roll=doc(db,"workspaces/ws1/inventory/item1/rolls/roll1");
  await assertFails(updateDoc(roll,{
    quantity:4,updatedBy:"employee1",updatedAt:serverTimestamp(),lastOperationId:"not-a-sale"
  }));
  await assertFails(setDoc(doc(db,"workspaces/ws1/sales/v2-private-field"),{
    schemaVersion:2,saleNo:"PRIVATE",date:"2026-12-22",kind:"rt",
    customerName:"Walk-in",customerPhone:"",note:"",
    gross:10,discount:0,paid:10,total:10,cost:4,profit:6,
    actorUid:"employee1",createdAt:serverTimestamp(),
    operationId:"v2-private-op",payloadHash:"v2-private-hash",lineCount:1,
    lines:[{lineId:"private-line",itemName:"External",quantity:1,unitPrice:10,lineTotal:10,external:true}],
    stockChanges:[]
  }));
});
