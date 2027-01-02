import { readNestedRollGuard, advanceNestedRollGuard } from "./stores-production-nested-roll-guard.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const identity = value => typeof value === "string" && value.trim() && !value.includes("/");
const keyOf = (materialId, rollId) => materialId + "|" + rollId;

/**
 * Pure transaction planner shared by sale, purchase, manual movement, transfer,
 * opening-stock and sale-reversal writers.
 *
 * Callers must supply a transaction-consistent snapshot and persist every
 * returned roll update atomically with the corresponding movement documents.
 * This planner performs no Firestore I/O and does not change the deployed
 * production roll schema by itself.
 */
export function planNestedRollGuardTransitions({ rolls, movements } = {}) {
  if (!Array.isArray(rolls) || !Array.isArray(movements)) {
    fail("roll_guard_batch_input_invalid");
  }

  const states = new Map();
  const seenMovementIds = new Set();

  for (const entry of rolls) {
    if (!entry || !identity(entry.materialId) || !identity(entry.rollId) ||
        !entry.roll || typeof entry.roll !== "object" || Array.isArray(entry.roll) ||
        !Array.isArray(entry.history)) {
      fail("roll_guard_batch_roll_invalid");
    }
    const key = keyOf(entry.materialId, entry.rollId);
    if (states.has(key)) fail("roll_guard_batch_duplicate_roll");
    for (const historical of entry.history) {
      if (!historical || !identity(historical.id) ||
          historical.mid !== entry.materialId || historical.rid !== entry.rollId ||
          seenMovementIds.has(historical.id)) {
        fail("roll_guard_batch_history_invalid");
      }
      seenMovementIds.add(historical.id);
    }
    const guard = readNestedRollGuard({
      roll: entry.roll,
      rollId: entry.rollId,
      ledgerAvailable: entry.ledgerAvailable,
      movements: entry.history
    });
    states.set(key, {
      materialId: entry.materialId,
      rollId: entry.rollId,
      initialAvailable: guard.available,
      initialRevision: guard.revision,
      guard,
      movementIds: []
    });
  }

  for (const movement of movements) {
    if (!movement || !identity(movement.mid) || !identity(movement.rid) ||
        !identity(movement.id) || seenMovementIds.has(movement.id)) {
      fail("roll_guard_batch_movement_identity_invalid");
    }
    const key = keyOf(movement.mid, movement.rid);
    const state = states.get(key);
    if (!state) fail("roll_guard_batch_target_missing");
    state.guard = advanceNestedRollGuard({
      guard: state.guard,
      movement,
      materialId: state.materialId,
      rollId: state.rollId
    });
    state.movementIds.push(movement.id);
    seenMovementIds.add(movement.id);
  }

  const updates = [...states.values()]
    .filter(state => state.movementIds.length)
    .sort((a, b) => keyOf(a.materialId, a.rollId).localeCompare(keyOf(b.materialId, b.rollId)))
    .map(state => Object.freeze({
      materialId: state.materialId,
      rollId: state.rollId,
      available: state.guard.available,
      revision: state.guard.revision,
      lastMovementId: state.guard.lastMovementId,
      movementIds: Object.freeze([...state.movementIds])
    }));

  return Object.freeze({
    readOnly: true,
    writesRequired: Object.freeze(["roll.available", "roll.revision", "roll.lastMovementId"]),
    movementCount: movements.length,
    affectedRollCount: updates.length,
    updates: Object.freeze(updates)
  });
}
