const test = require("node:test");
const assert = require("node:assert/strict");
const {
  initializeTestEnvironment
} = require("@firebase/rules-unit-testing");
const {
  doc, getDoc, setDoc, runTransaction
} = require("firebase/firestore");
const {
  planRollSale,
  assertRollSalePlanCurrent
} = require("../workers/employee-gateway/src/roll-stock-ledger.mjs");

const PROJECT_ID = "demo-khushfa-employee-requests";
let env;

test.before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT_ID });
});

test.after(async () => {
  if (env) await env.cleanup();
});

test("Firestore transaction prevents two concurrent sales from overselling one roll", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const ref = doc(db, "transaction-tests/roll-m1-r1");
    await setDoc(ref, { available: 10, revision: 12 });

    let firstReads = 0;
    let releaseReaders;
    const bothRead = new Promise(resolve => { releaseReaders = resolve; });
    const sell = quantity => runTransaction(db, async transaction => {
      const snapshot = await transaction.get(ref);
      assert.equal(snapshot.exists(), true);
      const current = snapshot.data();
      const plan = planRollSale({
        "m1|r1": { available: current.available, revision: current.revision }
      }, [{ materialId: "m1", rollId: "r1", quantity }]);

      // Force both initial transactions to read the same revision before either commits.
      if (firstReads < 2) {
        firstReads += 1;
        if (firstReads === 2) releaseReaders();
        await bothRead;
      }

      assertRollSalePlanCurrent({
        "m1|r1": { available: current.available, revision: current.revision }
      }, plan);
      const update = plan[0];
      transaction.update(ref, {
        available: update.nextAvailable,
        revision: update.nextRevision
      });
    });

    const outcomes = await Promise.allSettled([sell(7), sell(6)]);
    const winners = outcomes
      .map((result, index) => ({ result, quantity: [7, 6][index] }))
      .filter(item => item.result.status === "fulfilled");
    const losers = outcomes.filter(result => result.status === "rejected");
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    assert.equal(losers[0].reason.code, "insufficient_roll_stock");

    const finalSnapshot = await getDoc(ref);
    assert.equal(
      finalSnapshot.data().available,
      10 - winners[0].quantity,
      "final balance must reflect exactly the one committed sale"
    );
    assert.equal(finalSnapshot.data().revision, 13);
  });
});


test("manager approval commits roll balance, invoice and processed request exactly once", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const requestId = "approval-request-001";
    const requestRef = doc(db, "transaction-test-requests", requestId);
    const balanceRef = doc(db, "transaction-test-balances", "m1-r1");
    const invoiceRef = doc(db, "transaction-test-invoices", "invoice-" + requestId);

    await setDoc(requestRef, {
      requestId,
      status: "pending",
      createdBy: "employee1",
      lines: [{ materialId: "m1", rollId: "r1", quantity: 7, salePrice: 12 }]
    });
    await setDoc(balanceRef, { available: 10, revision: 4 });

    let initialReads = 0;
    let releaseReaders;
    const bothRead = new Promise(resolve => { releaseReaders = resolve; });

    const approve = () => runTransaction(db, async transaction => {
      // All reads precede every write, as required by Firestore transactions.
      const [requestSnapshot, balanceSnapshot, invoiceSnapshot] = await Promise.all([
        transaction.get(requestRef),
        transaction.get(balanceRef),
        transaction.get(invoiceRef)
      ]);
      assert.equal(requestSnapshot.exists(), true);
      assert.equal(balanceSnapshot.exists(), true);

      const request = requestSnapshot.data();
      if (request.status !== "pending") {
        throw Object.assign(new Error("sale_request_already_processed"), {
          code: "sale_request_already_processed"
        });
      }
      if (invoiceSnapshot.exists()) {
        throw Object.assign(new Error("sale_invoice_already_exists"), {
          code: "sale_invoice_already_exists"
        });
      }

      const balance = balanceSnapshot.data();
      const plan = planRollSale({
        "m1|r1": { available: balance.available, revision: balance.revision }
      }, request.lines);
      assertRollSalePlanCurrent({
        "m1|r1": { available: balance.available, revision: balance.revision }
      }, plan);

      // Force both attempts to observe the same pending request and stock revision.
      if (initialReads < 2) {
        initialReads += 1;
        if (initialReads === 2) releaseReaders();
        await bothRead;
      }

      const update = plan[0];
      transaction.update(balanceRef, {
        available: update.nextAvailable,
        revision: update.nextRevision
      });
      transaction.set(invoiceRef, {
        invoiceId: invoiceRef.id,
        sourceRequestId: requestId,
        lines: request.lines,
        status: "posted"
      });
      transaction.update(requestRef, {
        status: "approved",
        invoiceId: invoiceRef.id,
        processedBy: "owner1"
      });
    });

    const outcomes = await Promise.allSettled([approve(), approve()]);
    assert.equal(outcomes.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(outcomes.filter(result => result.status === "rejected").length, 1);

    const [finalRequest, finalBalance, finalInvoice] = await Promise.all([
      getDoc(requestRef), getDoc(balanceRef), getDoc(invoiceRef)
    ]);
    assert.equal(finalRequest.data().status, "approved");
    assert.equal(finalRequest.data().invoiceId, invoiceRef.id);
    assert.equal(finalBalance.data().available, 3);
    assert.equal(finalBalance.data().revision, 5);
    assert.equal(finalInvoice.exists(), true);
    assert.equal(finalInvoice.data().sourceRequestId, requestId);
  });
});

test("multi-roll approval aborts every write when any selected roll is insufficient", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const requestRef = doc(db, "transaction-test-requests", "multi-roll-abort-001");
    const firstRollRef = doc(db, "transaction-test-balances", "m1-r1");
    const secondRollRef = doc(db, "transaction-test-balances", "m1-r2");
    const invoiceRef = doc(db, "transaction-test-invoices", "invoice-multi-roll-abort-001");

    await setDoc(requestRef, {
      requestId: "multi-roll-abort-001",
      status: "pending",
      createdBy: "employee1",
      lines: [
        { materialId: "m1", rollId: "r1", quantity: 4, salePrice: 10 },
        { materialId: "m1", rollId: "r2", quantity: 6, salePrice: 10 }
      ]
    });
    await setDoc(firstRollRef, { available: 8, revision: 2 });
    await setDoc(secondRollRef, { available: 5, revision: 9 });

    const approve = () => runTransaction(db, async transaction => {
      const [requestSnapshot, firstSnapshot, secondSnapshot, invoiceSnapshot] = await Promise.all([
        transaction.get(requestRef),
        transaction.get(firstRollRef),
        transaction.get(secondRollRef),
        transaction.get(invoiceRef)
      ]);
      assert.equal(requestSnapshot.data().status, "pending");
      assert.equal(invoiceSnapshot.exists(), false);
      const request = requestSnapshot.data();
      const balances = {
        "m1|r1": firstSnapshot.data(),
        "m1|r2": secondSnapshot.data()
      };
      const plan = planRollSale(balances, request.lines);
      assertRollSalePlanCurrent(balances, plan);

      for (const update of plan) {
        transaction.update(update.key === "m1|r1" ? firstRollRef : secondRollRef, {
          available: update.nextAvailable,
          revision: update.nextRevision
        });
      }
      transaction.set(invoiceRef, {
        invoiceId: invoiceRef.id,
        sourceRequestId: request.requestId,
        lines: request.lines,
        status: "posted"
      });
      transaction.update(requestRef, { status: "approved", invoiceId: invoiceRef.id });
    });

    await assert.rejects(approve(), { code: "insufficient_roll_stock" });
    const [requestAfter, firstAfter, secondAfter, invoiceAfter] = await Promise.all([
      getDoc(requestRef), getDoc(firstRollRef), getDoc(secondRollRef), getDoc(invoiceRef)
    ]);
    assert.equal(requestAfter.data().status, "pending");
    assert.equal(firstAfter.data().available, 8, "first roll must not be partially deducted");
    assert.equal(firstAfter.data().revision, 2);
    assert.equal(secondAfter.data().available, 5);
    assert.equal(secondAfter.data().revision, 9);
    assert.equal(invoiceAfter.exists(), false, "invoice must not be partially created");
  });
});

