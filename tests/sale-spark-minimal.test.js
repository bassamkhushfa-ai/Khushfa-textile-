"use strict";
// Regression run after fixing Firestore rules syntax.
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
});
test.beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "workspaces/ws1/members/employee1"), { role: "employee", active: true });
    await setDoc(doc(db, "workspaces/ws1/stockPartitions/p1"), {
      balances: { r1: 20, r2: 10 }, lastSaleId: ""
    });
  });
});
test.after(async () => { if (env) await env.cleanup(); });

function refs(db, saleId = "sale-1") {
  return {
    sale: doc(db, `workspaces/ws1/sales/${saleId}`),
    stock: doc(db, "workspaces/ws1/stockPartitions/p1")
  };
}
function saleData(saleId = "sale-1") {
  return {
    saleNo: saleId, actorUid: "employee1", partitionId: "p1",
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
  const r = refs(db, "overdraw");
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 1, r2: 6 }, lastSaleId: "overdraw" });
    tx.set(r.sale, saleData("overdraw"));
  }));
});
test("employee cannot create a sale without the matching stock update", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "sale-without-stock");
  await assertFails(setDoc(r.sale, saleData("sale-without-stock")));
});
test("employee cannot update a partition without a matching sale", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "partition-only");
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 19 }, lastSaleId: "partition-only" });
  }));
});
test("employee cannot read stored sale documents", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(getDoc(doc(db, "workspaces/ws1/sales/private-sale")));
});
test("employee cannot inject private finance fields into a stock partition", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "inject-finance");
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, {
      balances: { ...stock.data().balances, r1: 17, r2: 6 },
      lastSaleId: "inject-finance",
      purchaseCost: 1,
      profit: 999
    });
    tx.set(r.sale, saleData("inject-finance"));
  }));
});
test("sale document ID must match the partition lastSaleId", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "different-id");
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 17, r2: 6 }, lastSaleId: "forged-id" });
    tx.set(r.sale, saleData("different-id"));
  }));
});
test("sale lines reject injected cost and profit fields", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "line-injection");
  const payload = saleData("line-injection");
  payload.lines[0].purchaseCost = 2;
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 17, r2: 6 }, lastSaleId: "line-injection" });
    tx.set(r.sale, payload);
  }));
});

test("employee cannot reuse an existing sale ID", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "duplicate-sale");
  await assertSucceeds(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 17, r2: 6 }, lastSaleId: "duplicate-sale" });
    tx.set(r.sale, saleData("duplicate-sale"));
  }));
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 14, r2: 2 }, lastSaleId: "duplicate-sale" });
    tx.set(r.sale, saleData("duplicate-sale"));
  }));
});
test("disabled employee cannot create a sale or change stock", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "workspaces/ws1/members/employee1"), {
      role: "employee", active: false
    });
  });
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "disabled-employee-sale");
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 17, r2: 6 }, lastSaleId: "disabled-employee-sale" });
    tx.set(r.sale, saleData("disabled-employee-sale"));
  }));
});

test("owner can read stored sale documents while employees cannot", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "workspaces/ws1/members/owner1"), { role: "owner", active: true });
    await setDoc(doc(db, "workspaces/ws1/sales/owner-visible-sale"), {
      saleNo: "owner-visible-sale", actorUid: "employee1", partitionId: "p1",
      createdAt: new Date(), gross: 70, discount: 0, total: 70,
      lineCount: 1,
      lines: [{ itemId: "a", rollId: "r1", quantity: 1, price: 70 }],
      changes: [{ rollId: "r1", quantity: 1 }]
    });
  });
  const ownerDb = env.authenticatedContext("owner1").firestore();
  const employeeDb = env.authenticatedContext("employee1").firestore();
  await assertSucceeds(getDoc(doc(ownerDb, "workspaces/ws1/sales/owner-visible-sale")));
  await assertFails(getDoc(doc(employeeDb, "workspaces/ws1/sales/owner-visible-sale")));
});

test("owner has read-only access to canonical sale records in this prototype", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "workspaces/ws1/members/owner1"), { role: "owner", active: true });
    await setDoc(doc(db, "workspaces/ws1/sales/read-only-sale"), {
      saleNo: "read-only-sale", actorUid: "employee1", partitionId: "p1",
      createdAt: new Date(), gross: 10, discount: 0, total: 10,
      lineCount: 1,
      lines: [{ itemId: "a", rollId: "r1", quantity: 1, price: 10 }],
      changes: [{ rollId: "r1", quantity: 1 }]
    });
  });
  const ownerDb = env.authenticatedContext("owner1").firestore();
  await assertFails(setDoc(doc(ownerDb, "workspaces/ws1/sales/read-only-sale"), {
    saleNo: "tampered"
  }));
});
