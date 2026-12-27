const test = require("node:test");
const assert = require("node:assert/strict");
const { auditStock } = require("../src/stock-audit.cjs");

test("reconstructs per-roll balances without changing source arrays", () => {
  const snapshot = {
    materials: [{ id: "m1", rolls: [{ id: "r1", open: "١٠", warehouse: "1" }] }],
    movements: [{ id: "m1-in", mid: "m1", rid: "r1", t: "in", q: "2" }, { id: "m1-out", mid: "m1", rid: "r1", t: "out", q: "3" }],
    sales: [{ id: "sale-1", void: false, lines: [{ mid: "m1", rid: "r1", q: "4" }] }]
  };
  const before = JSON.stringify(snapshot);
  const report = auditStock(snapshot);
  assert.equal(report.balances["m1|r1"], 5);
  assert.equal(report.readOnly, true);
  assert.equal(JSON.stringify(snapshot), before);
  assert.equal(report.counts.errors, 0);
});

test("flags orphan references, invalid quantities, unknown movement types and overselling", () => {
  const report = auditStock({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: "2" }] }],
    movements: [
      { id: "orphan-in", mid: "missing", rid: "r9", t: "in", q: 1 },
      { id: "unknown-type", mid: "m1", rid: "r1", t: "mystery", q: 1 },
      { id: "bad-quantity", mid: "m1", rid: "r1", t: "out", q: "bad" }
    ],
    sales: [{ id: "oversell-sale", lines: [{ mid: "m1", rid: "r1", q: 3 }] }]
  });
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes("orphan_movement"));
  assert.ok(codes.includes("unknown_movement_type"));
  assert.ok(codes.includes("invalid_movement_quantity"));
  assert.ok(codes.includes("negative_roll_balance"));
});

test("detects duplicate IDs and invalid opening balances", () => {
  const report = auditStock({
    materials: [
      { id: "m1", rolls: [{ id: "r1", open: "-2" }, { id: "r1", open: "4" }] },
      { id: "m1", rolls: [] }
    ]
  });
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes("invalid_opening_balance"));
  assert.ok(codes.includes("duplicate_roll_id"));
  assert.ok(codes.includes("duplicate_material_id"));
});

test("supports signed stocktake adjustments", () => {
  const report = auditStock({ materials: [{ id: "m", rolls: [{ id: "r", open: "5" }] }], movements: [{ id: "adjust-1", mid: "m", rid: "r", t: "adj", q: "-2" }] });
  assert.equal(report.balances["m|r"], 3);
  assert.equal(report.counts.errors, 0);
});

test("matches the live inventory-core roll calculation for valid ledger records", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const source = fs.readFileSync(path.join(__dirname, "../../../js/inventory-core.js"), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(source, sandbox, { filename: "js/inventory-core.js" });
  const materials = [{ id: "m", rolls: [{ id: "r", open: "20" }] }];
  const movements = [
    { mid: "m", rid: "r", t: "in", q: "5" },
    { mid: "m", rid: "r", t: "out", q: "2" },
    { mid: "m", rid: "r", t: "adj", q: "-3" }
  ];
  const sales = [
    { id: "s1", void: false, lines: [{ mid: "m", rid: "r", q: "4" }] },
    { id: "s2", void: true, lines: [{ mid: "m", rid: "r", q: "99" }] }
  ];
  const liveInventory = sandbox.window.KhushfaInventory({
    materials, movements, sales,
    round2: n => Math.round((n + Number.EPSILON) * 100) / 100,
    toNumber: n => Number(n) || 0
  });
  const liveBalance = liveInventory.rollStockMap()["m|r"];
  const auditBalance = auditStock({ materials, movements, sales }).balances["m|r"];
  assert.equal(liveBalance, 16);
  assert.equal(auditBalance, liveBalance);
});


test("flags duplicate or missing movement and sale identities", () => {
  const report = auditStock({
    materials: [{ id: "m", rolls: [{ id: "r", open: "10" }] }],
    movements: [
      { id: "move-1", mid: "m", rid: "r", t: "in", q: 1 },
      { id: "move-1", mid: "m", rid: "r", t: "in", q: 1 },
      { mid: "m", rid: "r", t: "out", q: 1 }
    ],
    sales: [
      { id: "sale-1", lines: [] },
      { id: "sale-1", lines: [] },
      { lines: [] },
      { id: "sale-bad", lines: "not-an-array" }
    ]
  });
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes("duplicate_movement_id"));
  assert.ok(codes.includes("invalid_movement_id"));
  assert.ok(codes.includes("duplicate_sale_id"));
  assert.ok(codes.includes("invalid_sale_id"));
  assert.ok(codes.includes("invalid_sale_lines"));
  // Invalid duplicate identities are reported but never applied to computed stock.
  assert.equal(report.balances["m|r"], 11);
  assert.equal(report.readOnly, true);
});


test("blocks migration preflight for incomplete or malformed sale lines", () => {
  const report = auditStock({
    materials: [{ id: "m", rolls: [{ id: "r", open: "20" }] }],
    sales: [
      { id: "s-incomplete", lines: [{ awaitingAllocation: true, q: "2" }] },
      { id: "s-no-roll", lines: [{ mid: "m", q: "2" }] },
      { id: "s-bad-line", lines: [null] },
      { id: "s-void-bad", void: true, lines: [{ mid: "m", q: "2" }] }
    ]
  });
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes("incomplete_sale_allocation"));
  assert.ok(codes.includes("invalid_sale_line_identity"));
  assert.ok(codes.includes("invalid_sale_line"));
  assert.equal(report.balances["m|r"], 20);
  assert.equal(report.readOnly, true);
});


test("validates void sale line integrity without applying its stock impact", () => {
  const report = auditStock({
    materials: [{ id: "m", rolls: [{ id: "r", open: "20" }] }],
    sales: [
      { id: "void-orphan", void: true, lines: [{ mid: "missing", rid: "roll-x", q: "3" }] },
      { id: "void-bad-qty", void: true, lines: [{ mid: "m", rid: "r", q: "0" }] },
      { id: "void-valid", void: true, lines: [{ mid: "m", rid: "r", q: "4" }] }
    ]
  });
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes("orphan_sale_line"));
  assert.ok(codes.includes("invalid_sale_quantity"));
  assert.equal(report.balances["m|r"], 20);
  assert.equal(report.readOnly, true);
});
