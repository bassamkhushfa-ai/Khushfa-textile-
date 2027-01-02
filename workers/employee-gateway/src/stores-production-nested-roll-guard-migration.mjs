import { readNestedRollGuard } from "./stores-production-nested-roll-guard.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
const identity = value => typeof value === "string" && value.trim() && !value.includes("/");
const quantity = (value, code, { signed = false } = {}) => {
  const n = Number(value);
  if (!Number.isFinite(n) || (signed ? n === 0 : n < 0)) fail(code);
  return round2(n);
};

/**
 * Read-only, deterministic preflight for bootstrapping the nested roll guard.
 * Input must be a transaction-consistent snapshot supplied by a manager-only
 * reader. Cost quantities are checked but never returned.
 */
export function planNestedRollGuardMigration({ materials, movements, costBalances = {} } = {}) {
  if (!Array.isArray(materials) || !Array.isArray(movements) ||
      !costBalances || typeof costBalances !== "object" || Array.isArray(costBalances)) {
    fail("roll_guard_migration_input_invalid");
  }

  const rolls = new Map();
  for (const material of materials) {
    if (!material || !identity(material.id) || !Array.isArray(material.rolls)) {
      fail("roll_guard_migration_material_invalid");
    }
    for (const roll of material.rolls) {
      if (!roll || !identity(roll.id)) fail("roll_guard_migration_roll_invalid");
      const key = material.id + "|" + roll.id;
      if (rolls.has(key)) fail("roll_guard_migration_duplicate_roll");
      const opening = quantity(roll.open ?? 0, "roll_guard_migration_opening_invalid");
      rolls.set(key, { materialId: material.id, rollId: roll.id, roll, opening, history: [] });
    }
  }

  const movementIds = new Set();
  const movementTotals = new Map();
  for (const movement of movements) {
    if (!movement || !identity(movement.id) || movementIds.has(movement.id)) {
      fail("roll_guard_migration_movement_identity_invalid");
    }
    movementIds.add(movement.id);
    if (!identity(movement.mid) || !identity(movement.rid) ||
        !["in", "out", "adj"].includes(movement.t)) {
      fail("roll_guard_migration_movement_invalid");
    }
    const key = movement.mid + "|" + movement.rid;
    const target = rolls.get(key);
    if (!target) fail("roll_guard_migration_orphan_movement");
    const q = quantity(movement.q, "roll_guard_migration_movement_quantity_invalid",
      { signed: movement.t === "adj" });
    if (q === 0) fail("roll_guard_migration_movement_quantity_invalid");
    const delta = movement.t === "in" ? q : movement.t === "out" ? -q : q;
    movementTotals.set(key, round2((movementTotals.get(key) ?? 0) + delta));
    target.history.push(movement);
  }

  const output = [];
  for (const [key, target] of rolls) {
    const ledgerAvailable = round2(target.opening + (movementTotals.get(key) ?? 0));
    if (ledgerAvailable < 0) fail("roll_guard_migration_negative_balance");
    const guard = readNestedRollGuard({
      roll: target.roll, rollId: target.rollId, ledgerAvailable, movements: target.history
    });
    if (Object.prototype.hasOwnProperty.call(costBalances, key)) {
      const costQuantity = quantity(
        typeof costBalances[key] === "object" && costBalances[key] !== null
          ? costBalances[key].quantity : costBalances[key],
        "roll_guard_migration_cost_quantity_invalid"
      );
      if (Math.abs(costQuantity - ledgerAvailable) > 0.01) {
        fail("roll_guard_migration_cost_ledger_mismatch");
      }
    }
    output.push(Object.freeze({
      key, materialId: target.materialId, rollId: target.rollId,
      available: guard.available, revision: guard.revision,
      lastMovementId: guard.lastMovementId, needsBootstrap: guard.legacy
    }));
  }

  for (const key of Object.keys(costBalances)) {
    if (!rolls.has(key)) fail("roll_guard_migration_orphan_cost_balance");
  }
  output.sort((a, b) => a.key.localeCompare(b.key));
  return Object.freeze({
    readOnly: true,
    migrationApplied: false,
    rollCount: output.length,
    legacyRollCount: output.filter(item => item.needsBootstrap).length,
    guardedRollCount: output.filter(item => !item.needsBootstrap).length,
    balances: Object.freeze(output)
  });
}
