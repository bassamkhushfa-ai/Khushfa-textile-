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
