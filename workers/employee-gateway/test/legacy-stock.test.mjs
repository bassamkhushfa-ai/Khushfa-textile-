import test from "node:test";
import assert from "node:assert/strict";
import { buildLegacyStockProjection } from "../src/legacy-stock.mjs";

test("matches installed stock arithmetic for incoming, outgoing and signed adjustments", () => {
  const result = buildLegacyStockProjection({
    stk: [{ id: "m1", rolls: [{ id: "r1", open: "20", warehouse: "1" }] }],
    mov: [
      { id: "in1", mid: "m1", rid: "r1", t: "in", q: "5" },
      { id: "out1", mid: "m1", rid: "r1", t: "out", q: "3" },
      { id: "adj1", mid: "m1", rid: "r1", t: "adj", q: "-4" }
    ],
    sal: []
  });
  assert.equal(result.rolls[0].quantity, 18);
  assert.equal(result.diagnostics.negativeBalanceCount, 0);
});

test("subtracts active sales, ignores void sales and supports excluding an invoice while editing", () => {
  const snapshot = {
    stk: [{ id: "m1", rolls: [{ id: "r1", open: "20", warehouse: "2" }] }],
    mov: [],
    sal: [
      { id: "active", lines: [{ mid: "m1", rid: "r1", q: "4" }] },
      { id: "void", void: true, lines: [{ mid: "m1", rid: "r1", q: "10" }] }
    ]
  };
  assert.equal(buildLegacyStockProjection(snapshot).rolls[0].quantity, 16);
  assert.equal(buildLegacyStockProjection(snapshot, { exceptSaleId: "active" }).rolls[0].quantity, 20);
});

test("ignores orphan historical movement and sale references exactly as the installed app does", () => {
  const result = buildLegacyStockProjection({
    stk: [{ id: "m1", rolls: [{ id: "current", open: "8", warehouse: "3" }] }],
    mov: [{ id: "old-move", mid: "m1", rid: "deleted-roll", t: "out", q: "100" }],
    sal: [{ id: "old-sale", lines: [{ mid: "m1", rid: "deleted-roll", q: "50" }] }]
  });
  assert.equal(result.rolls[0].quantity, 8);
  assert.equal(result.diagnostics.orphanMovementCount, 1);
  assert.equal(result.diagnostics.orphanSaleLineCount, 1);
  assert.equal(result.warehouseTotals["3"], 8);
});

test("supports all three warehouses and aggregates item quantities without negative stock", () => {
  const result = buildLegacyStockProjection({
    stk: [
      { id: "m1", rolls: [{ id: "r1", open: "5", warehouse: "1" }, { id: "r2", open: "7", warehouse: "2" }] },
      { id: "m2", rolls: [{ id: "r3", open: "9", warehouse: "3" }] }
    ],
    mov: [],
    sal: []
  });
  assert.deepEqual(result.warehouseTotals, { "1": 5, "2": 7, "3": 9 });
  assert.equal(result.stockByItem.m1, 12);
  assert.equal(result.stockByItem.m2, 9);
});

test("normalizes Arabic digits and decimal separators like the installed app", () => {
  const result = buildLegacyStockProjection({
    stk: [{ id: "m1", rolls: [{ id: "r1", open: "١٢٫٥", warehouse: "1" }] }],
    mov: [{ mid: "m1", rid: "r1", t: "in", q: "٢,٥" }],
    sal: []
  });
  assert.equal(result.rolls[0].quantity, 15);
});

test("does not mutate the supplied legacy snapshot", () => {
  const snapshot = {
    stk: [{ id: "m1", rolls: [{ id: "r1", open: "10", warehouse: "1" }] }],
    mov: [{ mid: "m1", rid: "r1", t: "out", q: "2" }],
    sal: []
  };
  const before = JSON.stringify(snapshot);
  buildLegacyStockProjection(snapshot);
  assert.equal(JSON.stringify(snapshot), before);
});
