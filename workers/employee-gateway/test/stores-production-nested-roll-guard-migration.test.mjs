import test from "node:test";
import assert from "node:assert/strict";
import { planNestedRollGuardMigration } from "../src/stores-production-nested-roll-guard-migration.mjs";

const base = () => ({
  materials: [{ id: "m1", rolls: [{ id: "r1", open: 10 }, { id: "r2", open: 5 }] }],
  movements: [
    { id: "in-1", mid: "m1", rid: "r1", t: "in", q: 2 },
    { id: "out-1", mid: "m1", rid: "r1", t: "out", q: 3 }
  ],
  costBalances: { "m1|r1": { quantity: 9 }, "m1|r2": 5 }
});

test("plans legacy bootstrap balances without writing or returning cost data", () => {
  const input = base();
  const before = structuredClone(input);
  const plan = planNestedRollGuardMigration(input);
  assert.equal(plan.readOnly, true);
  assert.equal(plan.migrationApplied, false);
  assert.equal(plan.rollCount, 2);
  assert.equal(plan.legacyRollCount, 2);
  assert.deepEqual(plan.balances, [
    { key: "m1|r1", materialId: "m1", rollId: "r1", available: 9, revision: 0, lastMovementId: "", needsBootstrap: true },
    { key: "m1|r2", materialId: "m1", rollId: "r2", available: 5, revision: 0, lastMovementId: "", needsBootstrap: true }
  ]);
  assert.deepEqual(input, before);
  assert.equal(JSON.stringify(plan).includes("costBalances"), false);
});

test("accepts a persisted guard only when it matches ledger and movement pointer", () => {
  const input = base();
  input.materials[0].rolls[0] = {
    id: "r1", open: 10, available: 9, revision: 3, lastMovementId: "out-1"
  };
  const plan = planNestedRollGuardMigration(input);
  assert.equal(plan.guardedRollCount, 1);
  assert.equal(plan.balances[0].revision, 3);
  assert.equal(plan.balances[0].lastMovementId, "out-1");
});

test("rejects a persisted guard whose available balance differs from ledger", () => {
  const input = base();
  input.materials[0].rolls[0] = {
    id: "r1", open: 10, available: 8, revision: 3, lastMovementId: "out-1"
  };
  assert.throws(() => planNestedRollGuardMigration(input),
    error => error.code === "roll_guard_ledger_mismatch");
});

test("rejects orphan, duplicate, malformed, and overselling movements", () => {
  const orphan = base(); orphan.movements.push({ id: "x", mid: "m1", rid: "gone", t: "in", q: 1 });
  assert.throws(() => planNestedRollGuardMigration(orphan), error => error.code === "roll_guard_migration_orphan_movement");
  const duplicate = base(); duplicate.movements.push({ ...duplicate.movements[0] });
  assert.throws(() => planNestedRollGuardMigration(duplicate), error => error.code === "roll_guard_migration_movement_identity_invalid");
  const oversell = base(); oversell.movements = [{ id: "x", mid: "m1", rid: "r1", t: "out", q: 11 }];
  assert.throws(() => planNestedRollGuardMigration(oversell), error => error.code === "roll_guard_migration_negative_balance");
  const malformed = base(); malformed.movements[0].q = 0;
  assert.throws(() => planNestedRollGuardMigration(malformed), error => error.code === "roll_guard_migration_movement_quantity_invalid");
});

test("rejects duplicate roll identities and incomplete material snapshots", () => {
  const duplicate = base(); duplicate.materials.push({ id: "m1", rolls: [{ id: "r1", open: 1 }] });
  assert.throws(() => planNestedRollGuardMigration(duplicate), error => error.code === "roll_guard_migration_duplicate_roll");
  assert.throws(() => planNestedRollGuardMigration({ materials: [], movements: "bad" }),
    error => error.code === "roll_guard_migration_input_invalid");
});

test("checks private cost quantities without exposing them in the plan", () => {
  const mismatch = base(); mismatch.costBalances["m1|r1"] = 8;
  assert.throws(() => planNestedRollGuardMigration(mismatch),
    error => error.code === "roll_guard_migration_cost_ledger_mismatch");
  const orphan = base(); orphan.costBalances["m1|missing"] = 1;
  assert.throws(() => planNestedRollGuardMigration(orphan),
    error => error.code === "roll_guard_migration_orphan_cost_balance");
});
