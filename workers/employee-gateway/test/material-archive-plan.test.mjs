import test from "node:test";
import assert from "node:assert/strict";
import { planMaterialArchive } from "../src/material-archive-plan.mjs";

test("plans archive only when every active roll has a known zero balance", () => {
  const plan = planMaterialArchive({
    materialId: "mat-1",
    rolls: [{ id: "r1" }, { id: "r2" }],
    balances: { "mat-1|r1": { available: 0 }, "mat-1|r2": { available: 0.00001 } }
  });
  assert.deepEqual(plan.rollIds, ["r1", "r2"]);
  assert.equal(plan.activeRollCount, 2);
  assert.equal(Object.isFrozen(plan), true);
  assert.equal(Object.isFrozen(plan.rolls), true);
});

test("rejects material archive if any roll still has stock", () => {
  assert.throws(() => planMaterialArchive({
    materialId: "mat-1", rolls: [{ id: "r1" }],
    balances: { "mat-1|r1": { available: 0.25 } }
  }), /material_archive_stock_not_zero/);
});

test("fails closed when any active roll balance is missing or invalid", () => {
  assert.throws(() => planMaterialArchive({
    materialId: "mat-1", rolls: [{ id: "r1" }], balances: {}
  }), /material_archive_roll_balance_missing/);
  assert.throws(() => planMaterialArchive({
    materialId: "mat-1", rolls: [{ id: "r1" }],
    balances: { "mat-1|r1": { available: "unknown" } }
  }), /material_archive_invalid_roll_balance/);
});

test("retains already archived rolls without requiring a current balance", () => {
  const plan = planMaterialArchive({
    materialId: "mat-1",
    rolls: [{ id: "r-old", archived: true }, { id: "r-live" }],
    balances: { "mat-1|r-live": { available: 0 } }
  });
  assert.deepEqual(plan.rollIds, ["r-live"]);
  assert.equal(plan.archivedRollCount, 1);
});

test("rejects duplicate roll identities and malformed material IDs", () => {
  assert.throws(() => planMaterialArchive({
    materialId: "mat-1", rolls: [{ id: "r1" }, { id: "r1" }],
    balances: { "mat-1|r1": { available: 0 } }
  }), /duplicate_material_archive_roll/);
  assert.throws(() => planMaterialArchive({
    materialId: "bad/id", rolls: [{ id: "r1" }],
    balances: { "bad/id|r1": { available: 0 } }
  }), /invalid_material_archive_id/);
});
