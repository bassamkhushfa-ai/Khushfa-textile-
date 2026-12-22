const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { initializeTestEnvironment, assertSucceeds } = require("@firebase/rules-unit-testing");
const { doc, setDoc, runTransaction, serverTimestamp } = require("firebase/firestore");

const PROJECT_ID = "demo-khushfa-sale-isolation-v2";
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
  });
});
test.after(async () => { if (env) await env.cleanup(); });

function sale(s) {
  return {
    saleNo: "S-" + s, date: "2026-12-22", kind: "rt",
    customerName: "Walk-in", customerPhone: "", note: "",
    gross: 20, discount: 0, paid: 20, total: 20,
    actorUid: "employee1", createdAt: new Date(),
    operationId: "op-" + s, payloadHash: "hash-" + s,
    lineCount: 1, eventIds: ["event-" + s],
    lines: [{ lineId: "line-" + s, itemName: "Fabric", quantity: 2,
      unitPrice: 10, lineTotal: 20, external: false,
      itemId: "item1", rollId: "roll1", eventId: "event-" + s }]
  };
}
function event(s) {
  return { kind: "sale", occurredAt: new Date(), actorUid: "employee1",
    saleId: "sale-" + s, operationId: "op-" + s,
    changes: [{ itemId: "item1", rollId: "roll1", quantityDelta: -2 }] };
}
function receipt(s) {
  return { operationId: "op-" + s, saleId: "sale-" + s,
    actorUid: "employee1", payloadHash: "hash-" + s,
    createdAt: new Date(), lineCount: 1 };
}
async function seed(s, { header = true, stockEvent = true, operationReceipt = true } = {}) {
  await env.withSecurityRulesDisabled(async (context) => {\n    const db = context.firestore();
    if (header) await setDoc(doc(db, "workspaces/ws1/sales/sale-" + s), sale(s));
    if (stockEvent) await setDoc(doc(db, "workspaces/ws1/stockEvents/event-" + s), event(s));
    if (operationReceipt) await setDoc(doc(db, "workspaces/ws1/operationReceipts/op-" + s), receipt(s));
  });
}
test("isolated sale-header create rule", async () => {
  await seed("header", { header: false });
  const db = env.authenticatedContext("employee1").firestore();
  await assertSucceeds(setDoc(doc(db, "workspaces/ws1/sales/sale-header"), sale("header")));
});
test("isolated aggregate stock-event create rule", async () => {
  await seed("event", { stockEvent: false });
  const db = env.authenticatedContext("employee1").firestore();
  await assertSucceeds(setDoc(doc(db, "workspaces/ws1/stockEvents/event-event"), event("event")));
});
test("isolated sale-receipt create rule", async () => {
  await seed("receipt", { operationReceipt: false });
  const db = env.authenticatedContext("employee1").firestore();
  await assertSucceeds(setDoc(doc(db, "workspaces/ws1/operationReceipts/op-receipt"), receipt("receipt")));
});
test("isolated event plus roll-update pair with linked header already present", async () => {
  await seed("roll", { header: true, stockEvent: false, operationReceipt: true });
  const db = env.authenticatedContext("employee1").firestore();
  const roll = doc(db, "workspaces/ws1/inventory/item1/rolls/roll1");
  const stockEvent = doc(db, "workspaces/ws1/stockEvents/event-roll");
  await assertSucceeds(runTransaction(db, async (tx) => {
    const current = await tx.get(roll);
    tx.update(roll, {
      quantity: current.data().quantity - 2,
      updatedBy: "employee1", updatedAt: serverTimestamp(), lastEventId: "event-roll"
    });
    tx.set(stockEvent, event("roll"));
  }));
});
