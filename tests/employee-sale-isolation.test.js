const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeTestEnvironment, assertSucceeds } = require("@firebase/rules-unit-testing");
const { doc, setDoc, serverTimestamp, runTransaction } = require("firebase/firestore");

const PROJECT_ID = "demo-khushfa-sale-isolation";
let env;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8") }
  });
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "workspaces/ws1/members/employee1"), { role: "employee", active: true });
    await setDoc(doc(db, "workspaces/ws1/inventory/item1/rolls/roll1"), {
      name: "Roll 1", warehouse: "1", quantity: 5, updatedBy: "owner1"
    });
    await setDoc(doc(db, "workspaces/ws1/inventory/item2/rolls/roll2"), {
      name: "Roll 2", warehouse: "1", quantity: 5, updatedBy: "owner1"
    });
  });
});

test.after(async () => { if (env) await env.cleanup(); });

async function commitSale(suffix, rollUpdates) {
  const db = env.authenticatedContext("employee1").firestore();
  const saleId = "sale-" + suffix;
  const operationId = "op-" + suffix;
  const eventId = "event-" + suffix;
  const sale = doc(db, "workspaces/ws1/sales/" + saleId);
  const receipt = doc(db, "workspaces/ws1/operationReceipts/" + operationId);
  const event = doc(db, "workspaces/ws1/stockEvents/" + eventId);
  const roll1 = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
  const roll2 = doc(db, "workspaces/ws1/inventory/item2/rolls/roll2");

  await runTransaction(db, async (tx) => {
    const [r1, r2] = await Promise.all([tx.get(roll1), tx.get(roll2)]);
    tx.set(sale, {
      saleNo: "S-" + suffix, date: "2026-12-22", kind: "rt",
      customerName: "Walk-in", customerPhone: "", note: "",
      gross: 45, discount: 0, paid: 45, total: 45,
      actorUid: "employee1", createdAt: serverTimestamp(),
      operationId, payloadHash: "hash-" + suffix, lineCount: 4,
      eventIds: [eventId],
      lines: [
        { lineId: "a-" + suffix, itemName: "Fabric sample", quantity: 2, unitPrice: 10, lineTotal: 20,
          external: false, itemId: "item1", rollId: "roll1", eventId },
        { lineId: "b-" + suffix, itemName: "Fabric sample", quantity: 1, unitPrice: 10, lineTotal: 10,
          external: false, itemId: "item1", rollId: "roll1", eventId },
        { lineId: "c-" + suffix, itemName: "Upholstery", quantity: 1, unitPrice: 10, lineTotal: 10,
          external: false, itemId: "item2", rollId: "roll2", eventId },
        { lineId: "d-" + suffix, itemName: "External accessory", quantity: 1, unitPrice: 5, lineTotal: 5,
          external: true }
      ]
    });
    if (rollUpdates >= 1) tx.update(roll1, {
      quantity: r1.data().quantity - 3, updatedBy: "employee1",
      updatedAt: serverTimestamp(), lastEventId: eventId
    });
    if (rollUpdates >= 2) tx.update(roll2, {
      quantity: r2.data().quantity - 1, updatedBy: "employee1",
      updatedAt: serverTimestamp(), lastEventId: eventId
    });
    tx.set(event, {
      kind: "sale", occurredAt: serverTimestamp(), actorUid: "employee1",
      saleId, operationId,
      changes: [
        { itemId: "item1", rollId: "roll1", quantityDelta: -3 },
        { itemId: "item2", rollId: "roll2", quantityDelta: -1 }
      ]
    });
    tx.set(receipt, {
      operationId, saleId, actorUid: "employee1", payloadHash: "hash-" + suffix,
      createdAt: serverTimestamp(), lineCount: 4
    });
  });
}

test("isolation A: sale header + event + receipt (no roll update)", async () => {
  await assertSucceeds(commitSale("isolate-a", 0));
});

test("isolation B: sale header + event + receipt + one roll update", async () => {
  await assertSucceeds(commitSale("isolate-b", 1));
});

test("isolation C: sale header + event + receipt + two roll updates", async () => {
  await assertSucceeds(commitSale("isolate-c", 2));
});
