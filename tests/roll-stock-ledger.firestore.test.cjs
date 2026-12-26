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
  const db = env.unauthenticatedContext().firestore();
  const ref = doc(db, "transaction-tests/roll-m1-r1");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "transaction-tests/roll-m1-r1"), {
      available: 10,
      revision: 12
    });
  });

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
  assert.equal(outcomes.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(outcomes.filter(result => result.status === "rejected").length, 1);

  const finalSnapshot = await getDoc(ref);
  assert.equal(finalSnapshot.data().available, 3);
  assert.equal(finalSnapshot.data().revision, 13);
});
