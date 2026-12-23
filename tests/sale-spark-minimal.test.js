"use strict";
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, setDoc, runTransaction, serverTimestamp, getDoc } = require("firebase/firestore");

const PROJECT_ID = "demo-khushfa-spark-minimal";
let env;
test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(path.join(__dirname, "sale-spark-minimal.rules"), "utf8") }
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "workspaces/ws1/members/employee1"), { role: "employee", active: true });
    await setDoc(doc(db, "workspaces/ws1/stockPartitions/p1"), {
      balances: { r1: 20, r2: 10 }, lastSaleId: ""
    });
  });
});
test.after(async () => { if (env) await env.cleanup(); });

function refs(db) {
  return {
    sale: doc(db, "workspaces/ws1/sales/sale-1"),
    stock: doc(db, "workspaces/ws1/stockPartitions/p1")
  };
}
function saleData() {
  return {
    saleNo: "S-1", actorUid: "employee1", partitionId: "p1",
    createdAt: serverTimestamp(), gross: 70, discount: 0, total: 70,
    lineCount: 4,
    lines: [
      { itemId: "a", rollId: "r1", quantity: 2, price: 10 },
      { itemId: "a", rollId: "r1", quantity: 1, price: 10 },
      { itemId: "b", rollId: "r2", quantity: 3, price: 10 },
      { itemId: "b", rollId: "r2", quantity: 1, price: 10 }
    ],
    changes: [{ rollId: "r1", quantity: 3 }, { rollId: "r2", quantity: 4 }]
  };
}
test("four invoice lines update two roll balances atomically in one partition", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db);
  await assertSucceeds(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    const balances = stock.data().balances;
    tx.update(r.stock, { balances: { ...balances, r1: 17, r2: 6 }, lastSaleId: "sale-1" });
    tx.set(r.sale, saleData());
  }));
  const stock = await getDoc(r.stock);
  assert.equal(stock.data().balances.r1, 17);
  assert.equal(stock.data().balances.r2, 6);
});
test("employee cannot deduct extra stock beyond the declared sale changes", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db);
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 1, r2: 6 }, lastSaleId: "sale-1" });
    tx.set(r.sale, saleData());
  }));
});
test("employee cannot create a sale without the matching stock update", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db);
  await assertFails(setDoc(r.sale, saleData()));
});
test("employee cannot update a partition without a matching sale", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db);
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 19 }, lastSaleId: "forged" });
  }));
});
test("employee cannot read stored sale documents", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(getDoc(doc(db, "workspaces/ws1/sales/sale-1")));
});
