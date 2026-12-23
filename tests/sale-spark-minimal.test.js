"use strict";
// Regression run including the multi-partition atomicity cases.
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, setDoc, deleteDoc, runTransaction, serverTimestamp, getDoc } = require("firebase/firestore");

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
    await setDoc(doc(db, "workspaces/ws1/stockPartitions/p2"), {
      balances: { r3: 8 }, lastSaleId: ""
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


test("one invoice updates two stock partitions atomically", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const p1 = doc(db, "workspaces/ws1/stockPartitions/p1");
  const p2 = doc(db, "workspaces/ws1/stockPartitions/p2");
  const sale = doc(db, "workspaces/ws1/sales/two-partition-sale");
  const payload = {
    ...saleData("two-partition-sale"),
    partitionId2: "p2",
    changes2: [{ rollId: "r3", quantity: 3 }]
  };
  await assertSucceeds(runTransaction(db, async (tx) => {
    const [a, b] = await Promise.all([tx.get(p1), tx.get(p2)]);
    tx.update(p1, { balances: { ...a.data().balances, r1: 17, r2: 6 }, lastSaleId: "two-partition-sale" });
    tx.update(p2, { balances: { ...b.data().balances, r3: 5 }, lastSaleId: "two-partition-sale" });
    tx.set(sale, payload);
  }));
  const [a, b] = await Promise.all([getDoc(p1), getDoc(p2)]);
  assert.equal(a.data().balances.r1, 17);
  assert.equal(a.data().balances.r2, 6);
  assert.equal(b.data().balances.r3, 5);
});

test("sale touching a missing second partition is rejected without changing the first", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), "workspaces/ws1/stockPartitions/p2"));
  });
  const db = env.authenticatedContext("employee1").firestore();
  const p1 = doc(db, "workspaces/ws1/stockPartitions/p1");
  const p2 = doc(db, "workspaces/ws1/stockPartitions/p2");
  const sale = doc(db, "workspaces/ws1/sales/missing-second-partition");
  const payload = {
    ...saleData("missing-second-partition"),
    partitionId2: "p2",
    changes2: [{ rollId: "r3", quantity: 3 }]
  };
  await assertFails(runTransaction(db, async (tx) => {
    const a = await tx.get(p1);
    tx.update(p1, { balances: { ...a.data().balances, r1: 17, r2: 6 }, lastSaleId: "missing-second-partition" });
    tx.set(sale, payload);
  }));
  const a = await getDoc(p1);
  assert.equal(a.data().balances.r1, 20);
  assert.equal(a.data().lastSaleId, "");
});

test("invalid second-partition deduction aborts the entire invoice transaction", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const p1 = doc(db, "workspaces/ws1/stockPartitions/p1");
  const p2 = doc(db, "workspaces/ws1/stockPartitions/p2");
  const sale = doc(db, "workspaces/ws1/sales/invalid-second-partition");
  const payload = {
    ...saleData("invalid-second-partition"),
    partitionId2: "p2",
    changes2: [{ rollId: "r3", quantity: 3 }]
  };
  await assertFails(runTransaction(db, async (tx) => {
    const [a, b] = await Promise.all([tx.get(p1), tx.get(p2)]);
    tx.update(p1, { balances: { ...a.data().balances, r1: 17, r2: 6 }, lastSaleId: "invalid-second-partition" });
    tx.update(p2, { balances: { ...b.data().balances, r3: 1 }, lastSaleId: "invalid-second-partition" });
    tx.set(sale, payload);
  }));
  const [a, b] = await Promise.all([getDoc(p1), getDoc(p2)]);
  assert.equal(a.data().balances.r1, 20);
  assert.equal(a.data().balances.r2, 10);
  assert.equal(a.data().lastSaleId, "");
  assert.equal(b.data().balances.r3, 8);
  assert.equal(b.data().lastSaleId, "");
});

test("sale gross must equal the sum of line quantity times unit price", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "wrong-gross");
  const payload = saleData("wrong-gross");
  payload.gross = 71;
  payload.total = 71;
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 17, r2: 6 }, lastSaleId: "wrong-gross" });
    tx.set(r.sale, payload);
  }));
});

test("changing a line price without updating invoice gross is rejected", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "wrong-line-price");
  const payload = saleData("wrong-line-price");
  payload.lines[0].price = 11;
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 17, r2: 6 }, lastSaleId: "wrong-line-price" });
    tx.set(r.sale, payload);
  }));
});

test("stock deduction must equal the summed quantities for that roll in invoice lines", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "under-deduct");
  const payload = saleData("under-deduct");
  payload.changes[0].quantity = 2;
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 18, r2: 6 }, lastSaleId: "under-deduct" });
    tx.set(r.sale, payload);
  }));
});

test("every invoice line roll must have a matching stock deduction", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const r = refs(db, "missing-roll-change");
  const payload = saleData("missing-roll-change");
  payload.lines[0].rollId = "r3";
  payload.lines[1].rollId = "r3";
  await assertFails(runTransaction(db, async (tx) => {
    const stock = await tx.get(r.stock);
    tx.update(r.stock, { balances: { ...stock.data().balances, r1: 17, r2: 6 }, lastSaleId: "missing-roll-change" });
    tx.set(r.sale, payload);
  }));
});

test("second partition deduction must also match its invoice line quantities", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const p1 = doc(db, "workspaces/ws1/stockPartitions/p1");
  const p2 = doc(db, "workspaces/ws1/stockPartitions/p2");
  const sale = doc(db, "workspaces/ws1/sales/wrong-second-deduction");
  const payload = {
    ...saleData("wrong-second-deduction"),
    partitionId2: "p2",
    changes2: [{ rollId: "r3", quantity: 2 }]
  };
  payload.lines.push({ itemId: "c", rollId: "r3", quantity: 3, price: 10 });
  payload.lineCount = 5;
  payload.gross = 100;
  payload.total = 100;
  await assertFails(runTransaction(db, async (tx) => {
    const [a, b] = await Promise.all([tx.get(p1), tx.get(p2)]);
    tx.update(p1, { balances: { ...a.data().balances, r1: 17, r2: 6 }, lastSaleId: "wrong-second-deduction" });
    tx.update(p2, { balances: { ...b.data().balances, r3: 6 }, lastSaleId: "wrong-second-deduction" });
    tx.set(sale, payload);
  }));
});
