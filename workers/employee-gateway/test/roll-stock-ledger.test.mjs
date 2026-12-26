import test from "node:test";
import assert from "node:assert/strict";
import { parseStockQuantity, reconstructLegacyRollBalances, planRollSale } from "../src/roll-stock-ledger.mjs";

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
