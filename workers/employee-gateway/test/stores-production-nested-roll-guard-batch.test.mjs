import test from "node:test";
import assert from "node:assert/strict";
import { planNestedRollGuardTransitions } from "../src/stores-production-nested-roll-guard-batch.mjs";

const roll = (id, open, available, revision, lastMovementId = "") => ({
  materialId: "m1", rollId: id,
  roll: { id, name: id, open, warehouse: "1",
    ...(revision === 0 ? {} : { available, revision, lastMovementId }) },
  ledgerAvailable: available,
  history: lastMovementId ? [{
    id: lastMovementId, mid: "m1", rid: id, t: "out", q: open - available
  }] : []
});

test("plans multiple sale lines on one roll as sequential guarded transitions", () => {
  const result = planNestedRollGuardTransitions({
    rolls: [roll("r1", 10, 8, 2, "prior-out")],
    movements: [
      { id: "sale-line-1", mid: "m1", rid: "r1", t: "out", q: 2 },
      { id: "sale-line-2", mid: "m1", rid: "r1", t: "out", q: 1 }
    ]
  });
  assert.deepEqual(result.updates, [{
    materialId: "m1", rollId: "r1", available: 5, revision: 4,
    lastMovementId: "sale-line-2", movementIds: ["sale-line-1", "sale-line-2"]
  }]);
  assert.equal(result.readOnly, true);
});

test("plans a warehouse transfer as paired out/in updates", () => {
  const result = planNestedRollGuardTransitions({
    rolls: [roll("source", 10, 10, 1), {
      materialId: "m1", rollId: "target",
      roll: { id: "target", name: "target", open: 4, warehouse: "2" },
      ledgerAvailable: 4, history: []
    }],
    movements: [
      { id: "transfer-out", mid: "m1", rid: "source", t: "out", q: 3 },
      { id: "transfer-in", mid: "m1", rid: "target", t: "in", q: 3 }
    ]
  });
  assert.deepEqual(result.updates.map(x => [x.rollId, x.available, x.revision, x.lastMovementId]), [
    ["source", 7, 2, "transfer-out"],
    ["target", 7, 1, "transfer-in"]
  ]);
});

test("supports purchase receipts, signed adjustments, and reversal receipts", () => {
  const result = planNestedRollGuardTransitions({
    rolls: [roll("r1", 10, 8, 2, "prior-out")],
    movements: [
      { id: "purchase-in", mid: "m1", rid: "r1", t: "in", q: 4 },
      { id: "manual-adjust", mid: "m1", rid: "r1", t: "adj", q: -1 },
      { id: "sale-restore", mid: "m1", rid: "r1", t: "in", q: 2 }
    ]
  });
  assert.deepEqual(result.updates[0], {
    materialId: "m1", rollId: "r1", available: 13, revision: 5,
    lastMovementId: "sale-restore",
    movementIds: ["purchase-in", "manual-adjust", "sale-restore"]
  });
});

test("rejects unknown rolls, duplicate movement IDs and overselling batches", () => {
  const base = { rolls: [roll("r1", 5, 5, 1)], movements: [] };
  assert.throws(() => planNestedRollGuardTransitions({
    ...base, movements: [{ id: "x", mid: "m1", rid: "missing", t: "in", q: 1 }]
  }), { code: "roll_guard_batch_target_missing" });
  assert.throws(() => planNestedRollGuardTransitions({
    ...base, movements: [
      { id: "x", mid: "m1", rid: "r1", t: "in", q: 1 },
      { id: "x", mid: "m1", rid: "r1", t: "in", q: 1 }
    ]
  }), { code: "roll_guard_batch_movement_identity_invalid" });
  assert.throws(() => planNestedRollGuardTransitions({
    ...base, movements: [{ id: "oversell", mid: "m1", rid: "r1", t: "out", q: 6 }]
  }), { code: "roll_guard_insufficient_stock" });
});

test("rejects duplicate roll snapshots and duplicate historical movement identities", () => {
  const first = roll("r1", 5, 5, 1);
  assert.throws(() => planNestedRollGuardTransitions({
    rolls: [first, first], movements: []
  }), { code: "roll_guard_batch_duplicate_roll" });
  assert.throws(() => planNestedRollGuardTransitions({
    rolls: [roll("r1", 5, 5, 1, "same"), roll("r2", 5, 5, 1, "same")],
    movements: []
  }), { code: "roll_guard_batch_history_invalid" });
});
