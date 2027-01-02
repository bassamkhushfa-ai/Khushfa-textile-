import test from "node:test";
import assert from "node:assert/strict";
import { parseStockQuantity, reconstructLegacyRollBalances, planRollSale, planRollSaleStateChange, extractLegacyStockSnapshotFromBackup, planLegacyRollBalanceMigration } from "../src/roll-stock-ledger.mjs";

test("reconstructs roll balances from opening stock, signed movements and active sales", () => {
  const balances = reconstructLegacyRollBalances({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: "20" }, { id: "r2", open: "١٠٫٥" }] }],
    movements: [
      { mid: "m1", rid: "r1", t: "in", q: "5" },
      { mid: "m1", rid: "r1", t: "out", q: "2" },
      { mid: "m1", rid: "r2", t: "adj", q: "-1.5" }
    ],
    sales: [
      { void: false, lines: [{ mid: "m1", rid: "r1", q: "7.5" }, { mid: "m1", rid: "r2", q: "2" }] },
      { void: true, lines: [{ mid: "m1", rid: "r1", q: "99" }] }
    ]
  });
  assert.equal(balances["m1|r1"], 15.5);
  assert.equal(balances["m1|r2"], 7);
  assert.equal(Object.isFrozen(balances), true);
});

test("parses Arabic and Persian digits and decimal separators", () => {
  assert.equal(parseStockQuantity("١٢٫٥"), 12.5);
  assert.equal(parseStockQuantity("۱۲,۵"), 12.5);
});

test("aggregates repeated lines for the same roll and emits revision-checked updates", () => {
  const updates = planRollSale({ "m1|r1": { available: 10, revision: 4 } }, [
    { materialId: "m1", rollId: "r1", quantity: 2.25 },
    { materialId: "m1", rollId: "r1", quantity: 3.25 }
  ]);
  assert.deepEqual(updates, [{
    key: "m1|r1", quantity: 5.5, expectedRevision: 4,
    nextRevision: 5, previousAvailable: 10, nextAvailable: 4.5
  }]);
  assert.equal(Object.isFrozen(updates), true);
});

test("rejects overselling, missing balance docs and invalid revisions", () => {
  assert.throws(() => planRollSale({ "m1|r1": { available: 4, revision: 1 } }, [
    { materialId: "m1", rollId: "r1", quantity: 4.01 }
  ]), { code: "insufficient_roll_stock" });
  assert.throws(() => planRollSale({}, [
    { materialId: "m1", rollId: "r1", quantity: 1 }
  ]), { code: "missing_or_invalid_roll_balance" });
  assert.throws(() => planRollSale({ "m1|r1": { available: 4, revision: -1 } }, [
    { materialId: "m1", rollId: "r1", quantity: 1 }
  ]), { code: "missing_or_invalid_roll_balance" });
});

test("rejects duplicate legacy roll identities instead of silently merging balances", () => {
  assert.throws(() => reconstructLegacyRollBalances({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 2 }, { id: "r1", open: 3 }] }]
  }), { code: "duplicate_roll_identity" });
});


test("creates a read-only migration plan and preserves matching existing revisions", async () => {
  const { planLegacyRollBalanceMigration } = await import("../src/roll-stock-ledger.mjs");
  const snapshot = {
    materials: [{ id: "m1", rolls: [{ id: "r1", open: "20" }, { id: "r2", open: "8" }] }],
    movements: [{ mid: "m1", rid: "r1", t: "out", q: "2" }],
    sales: [{ void: false, lines: [{ mid: "m1", rid: "r1", q: "3" }] }]
  };
  const plan = planLegacyRollBalanceMigration(snapshot, {
    "m1|r1": { available: 15, revision: 7 }
  });
  assert.deepEqual(plan, {
    rollCount: 2,
    matchedExisting: 1,
    createCount: 1,
    balances: [
      { key: "m1|r1", materialId: "m1", rollId: "r1", available: 15, revision: 7 },
      { key: "m1|r2", materialId: "m1", rollId: "r2", available: 8, revision: 0 }
    ]
  });
  assert.equal(Object.isFrozen(plan), true);
  assert.equal(Object.isFrozen(plan.balances), true);
});

test("refuses missing historical roll references and negative reconstructed balances", async () => {
  const { planLegacyRollBalanceMigration } = await import("../src/roll-stock-ledger.mjs");
  assert.throws(() => planLegacyRollBalanceMigration({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 5 }] }],
    movements: [{ mid: "m1", rid: "gone", t: "in", q: 1 }],
    sales: []
  }), { code: "movement_references_missing_roll" });
  assert.throws(() => planLegacyRollBalanceMigration({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 5 }] }],
    movements: [],
    sales: [{ void: false, lines: [{ mid: "m1", rid: "gone", q: 1 }] }]
  }), { code: "sale_references_missing_roll" });
  assert.throws(() => planLegacyRollBalanceMigration({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 1 }] }],
    movements: [],
    sales: [{ void: false, lines: [{ mid: "m1", rid: "r1", q: 2 }] }]
  }), { code: "negative_legacy_roll_balance" });
});

test("refuses mismatched, malformed or orphaned pre-existing balance documents", async () => {
  const { planLegacyRollBalanceMigration } = await import("../src/roll-stock-ledger.mjs");
  const snapshot = {
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 5 }] }],
    movements: [],
    sales: []
  };
  assert.throws(() => planLegacyRollBalanceMigration(snapshot, {
    "m1|r1": { available: 4, revision: 2 }
  }), { code: "existing_balance_mismatch" });
  assert.throws(() => planLegacyRollBalanceMigration(snapshot, {
    "m1|r1": { available: 5, revision: -1 }
  }), { code: "invalid_existing_roll_balance" });
  assert.throws(() => planLegacyRollBalanceMigration(snapshot, {
    "m1|gone": { available: 5, revision: 0 }
  }), { code: "orphan_existing_roll_balance" });
});


test("rejects invalid movement kinds, negative opening stock and non-positive sale quantities", async () => {
  const { planLegacyRollBalanceMigration } = await import("../src/roll-stock-ledger.mjs");
  assert.throws(() => planLegacyRollBalanceMigration({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: -1 }] }],
    movements: [],
    sales: []
  }), { code: "negative_opening_roll_balance" });
  assert.throws(() => planLegacyRollBalanceMigration({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 5 }] }],
    movements: [{ mid: "m1", rid: "r1", t: "transfer", q: 1 }],
    sales: []
  }), { code: "invalid_movement_type" });
  assert.throws(() => planLegacyRollBalanceMigration({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 5 }] }],
    movements: [],
    sales: [{ void: false, lines: [{ mid: "m1", rid: "r1", q: -1 }] }]
  }), { code: "invalid_sale_quantity" });
});


test("rejects a competing sale plan after another transaction advances the roll revision", async () => {
  const { assertRollSalePlanCurrent } = await import("../src/roll-stock-ledger.mjs");
  const original = { "m1|r1": { available: 10, revision: 12 } };
  const firstPlan = planRollSale(original, [
    { materialId: "m1", rollId: "r1", quantity: 7 }
  ]);
  const competingPlan = planRollSale(original, [
    { materialId: "m1", rollId: "r1", quantity: 6 }
  ]);

  assert.equal(assertRollSalePlanCurrent(original, firstPlan), true);
  const afterFirstCommit = {
    "m1|r1": { available: firstPlan[0].nextAvailable, revision: firstPlan[0].nextRevision }
  };
  assert.throws(
    () => assertRollSalePlanCurrent(afterFirstCommit, competingPlan),
    { code: "stale_roll_balance_revision" }
  );
  assert.equal(afterFirstCommit["m1|r1"].available, 3);
  assert.equal(afterFirstCommit["m1|r1"].revision, 13);
});

test("extracts the three stock arrays from a KHUSHFA backup without mutating it", () => {
  const backup = {
    app: "khushfa-measure",
    version: 1,
    stk: [{ id: "m1", rolls: [{ id: "r1", open: "12" }] }],
    mov: [{ mid: "m1", rid: "r1", t: "out", q: "2" }],
    sal: [{ id: "s1", void: false, lines: [{ mid: "m1", rid: "r1", q: "3" }] }]
  };
  const snapshot = extractLegacyStockSnapshotFromBackup(backup);
  assert.deepEqual(snapshot, {
    materials: backup.stk,
    movements: backup.mov,
    sales: backup.sal
  });
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.materials), true);
  assert.equal(backup.stk[0].rolls[0].open, "12");
  assert.deepEqual(planLegacyRollBalanceMigration(snapshot).balances, [
    { key: "m1|r1", materialId: "m1", rollId: "r1", available: 7, revision: 0 }
  ]);
});

test("rejects non-KHUSHFA backups and backups missing any stock array", () => {
  assert.throws(() => extractLegacyStockSnapshotFromBackup({ app: "other", stk: [], mov: [], sal: [] }), {
    code: "invalid_khushfa_backup_stock_snapshot"
  });
  assert.throws(() => extractLegacyStockSnapshotFromBackup({ app: "khushfa-measure", stk: [], mov: [] }), {
    code: "invalid_khushfa_backup_stock_snapshot"
  });
});


test("plans inbound, outbound and signed adjustment movements with revision guards", async () => {
  const { planRollMovement } = await import("../src/roll-stock-ledger.mjs");
  const current = { "m1|r1": { available: 8, revision: 3 } };
  assert.deepEqual(planRollMovement(current, { materialId: "m1", rollId: "r1", type: "in", quantity: 4 })[0], {
    key: "m1|r1", type: "in", quantity: 4, expectedRevision: 3,
    nextRevision: 4, previousAvailable: 8, nextAvailable: 12
  });
  assert.equal(planRollMovement(current, { materialId: "m1", rollId: "r1", type: "out", quantity: 3 })[0].nextAvailable, 5);
  assert.equal(planRollMovement(current, { materialId: "m1", rollId: "r1", type: "adj", quantity: -2 })[0].nextAvailable, 6);
  assert.throws(() => planRollMovement(current, { materialId: "m1", rollId: "r1", type: "out", quantity: 9 }), { code: "insufficient_roll_stock" });
  assert.throws(() => planRollMovement(current, { materialId: "m1", rollId: "r1", type: "adj", quantity: -9 }), { code: "insufficient_roll_stock" });
  assert.throws(() => planRollMovement(current, { materialId: "m1", rollId: "r1", type: "delete", quantity: 1 }), { code: "invalid_roll_movement" });
});

test("plans warehouse transfer as paired source and destination changes", async () => {
  const { planRollTransfer, assertRollSalePlanCurrent } = await import("../src/roll-stock-ledger.mjs");
  const balances = {
    "m1|r1": { available: 12, revision: 2 },
    "m1|r2": { available: 3, revision: 8 }
  };
  const plan = planRollTransfer(balances, { materialId: "m1", fromRollId: "r1", toRollId: "r2", quantity: 5 });
  assert.deepEqual(plan.map(x => [x.key, x.type, x.nextAvailable, x.nextRevision]), [
    ["m1|r1", "out", 7, 3],
    ["m1|r2", "in", 8, 9]
  ]);
  assert.equal(assertRollSalePlanCurrent(balances, plan), true);
  assert.throws(() => planRollTransfer(balances, { materialId: "m1", fromRollId: "r1", toRollId: "r2", quantity: 13 }), { code: "insufficient_roll_stock" });
  assert.throws(() => planRollTransfer(balances, { materialId: "m1", fromRollId: "r1", toRollId: "r1", quantity: 1 }), { code: "invalid_roll_transfer" });
});


test("refuses malformed material roll lists instead of silently omitting inventory", async () => {
  const { planLegacyRollBalanceMigration } = await import("../src/roll-stock-ledger.mjs");
  assert.throws(() => planLegacyRollBalanceMigration({
    materials: [{ id: "m1" }],
    movements: [],
    sales: []
  }), { code: "invalid_legacy_roll_list" });
});

test("rejects zero-quantity stocktake adjustments consistently with the stock audit", async () => {
  const { planLegacyRollBalanceMigration } = await import("../src/roll-stock-ledger.mjs");
  assert.throws(() => planLegacyRollBalanceMigration({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 5 }] }],
    movements: [{ mid: "m1", rid: "r1", t: "adj", q: 0 }],
    sales: []
  }), { code: "invalid_movement_quantity" });
});


test("voiding a saved sale returns quantities to their original rolls with revision checks", () => {
  const updates = planRollSaleStateChange(
    { "m1|r1": { available: 4, revision: 7 }, "m1|r2": { available: 2, revision: 3 } },
    [
      { materialId: "m1", rollId: "r1", quantity: 2 },
      { materialId: "m1", rollId: "r1", quantity: 1.5 },
      { materialId: "m1", rollId: "r2", quantity: 1 }
    ],
    "void"
  );
  assert.deepEqual(updates, [
    { key: "m1|r1", action: "void", type: "in", quantity: 3.5, expectedRevision: 7, nextRevision: 8, previousAvailable: 4, nextAvailable: 7.5 },
    { key: "m1|r2", action: "void", type: "in", quantity: 1, expectedRevision: 3, nextRevision: 4, previousAvailable: 2, nextAvailable: 3 }
  ]);
  assert.equal(Object.isFrozen(updates), true);
});

test("restoring a voided sale deducts the original quantities and rejects insufficient stock", () => {
  const updates = planRollSaleStateChange(
    { "m1|r1": { available: 8, revision: 9 } },
    [{ materialId: "m1", rollId: "r1", quantity: 5 }],
    "restore"
  );
  assert.deepEqual(updates, [
    { key: "m1|r1", action: "restore", type: "out", quantity: 5, expectedRevision: 9, nextRevision: 10, previousAvailable: 8, nextAvailable: 3 }
  ]);
  assert.throws(() => planRollSaleStateChange(
    { "m1|r1": { available: 4, revision: 9 } },
    [{ materialId: "m1", rollId: "r1", quantity: 5 }],
    "restore"
  ), { code: "insufficient_roll_stock" });
});

test("sale state planner rejects invalid action, empty and malformed lines", () => {
  assert.throws(() => planRollSaleStateChange({}, [], "void"), { code: "invalid_roll_sale_state_change" });
  assert.throws(() => planRollSaleStateChange({}, [{ materialId: "m1", rollId: "r1", quantity: 1 }], "delete"), { code: "invalid_roll_sale_state_change" });
  assert.throws(() => planRollSaleStateChange({}, [{ materialId: "m1", rollId: "r1", quantity: 0 }], "void"), { code: "invalid_roll_sale_state_change_line" });
});
