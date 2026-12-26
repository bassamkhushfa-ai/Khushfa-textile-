import test from "node:test";
import assert from "node:assert/strict";
import { buildLegacyRollMigrationAuditReport } from "../src/roll-stock-migration-report.mjs";

test("builds a read-only stock migration preflight summary from legacy data", () => {
  const snapshot = {
    materials: [
      { id: "m1", rolls: [{ id: "r1", open: 20 }, { id: "r2", open: 10 }] },
      { id: "external-1", external: true }
    ],
    movements: [{ mid: "m1", rid: "r1", t: "out", q: 2 }],
    sales: [
      { void: false, lines: [{ mid: "m1", rid: "r1", q: 3 }, { external: true }] },
      { void: true, lines: [{ mid: "m1", rid: "r2", q: 50 }] }
    ]
  };
  const before = structuredClone(snapshot);
  const report = buildLegacyRollMigrationAuditReport(snapshot, {
    "m1|r2": { available: 10, revision: 4 }
  });

  assert.deepEqual(report, {
    readOnly: true,
    preflightPassed: true,
    migrationApplied: false,
    materialCount: 1,
    rollCount: 2,
    movementCount: 1,
    activeSaleCount: 1,
    activeSaleLineCount: 1,
    matchedExistingBalanceCount: 1,
    balancesToCreateCount: 1,
    totalAvailable: 25,
    balances: [
      { key: "m1|r1", materialId: "m1", rollId: "r1", available: 15, revision: 0 },
      { key: "m1|r2", materialId: "m1", rollId: "r2", available: 10, revision: 4 }
    ]
  });
  assert.deepEqual(snapshot, before);
});

test("audit fails closed on missing legacy roll references", () => {
  assert.throws(() => buildLegacyRollMigrationAuditReport({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 4 }] }],
    movements: [{ mid: "m1", rid: "deleted-roll", t: "in", q: 2 }],
    sales: []
  }), error => error.code === "movement_references_missing_roll");
});

test("audit rejects an existing balance that differs from reconstructed stock", () => {
  assert.throws(() => buildLegacyRollMigrationAuditReport({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 4 }] }],
    movements: [],
    sales: []
  }, { "m1|r1": { available: 3, revision: 2 } }), error => error.code === "existing_balance_mismatch");
});


test("migration preflight rejects legacy roll warehouses outside 1, 2, or 3", () => {
  assert.throws(() => buildLegacyRollMigrationAuditReport({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: 4, warehouse: "4" }] }],
    movements: [],
    sales: []
  }), error => error.code === "invalid_legacy_warehouse");
});

test("migration preflight rejects identities that the Firestore ledger adapter cannot accept", () => {
  const slashMaterial = {
    materials: [{ id: "m/1", rolls: [{ id: "r1", open: 4 }] }],
    movements: [],
    sales: []
  };
  const slashRoll = {
    materials: [{ id: "m1", rolls: [{ id: "r/1", open: 4 }] }],
    movements: [],
    sales: []
  };
  assert.throws(() => buildLegacyRollMigrationAuditReport(slashMaterial),
    error => error.code === "duplicate_or_missing_material_identity");
  assert.throws(() => buildLegacyRollMigrationAuditReport(slashRoll),
    error => error.code === "missing_roll_identity");
});
