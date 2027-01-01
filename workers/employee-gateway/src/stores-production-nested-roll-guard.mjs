/**
 * Shared nested-roll guard protocol for every stock writer.
 *
 * Pure helper: callers must use it inside the same Firestore transaction that
 * reads/writes the roll and appends its movement. Legacy rolls can be bootstrapped
 * from transaction-read ledger history; the first mutation writes revision 1.
 * This module never reads or emits private cost data.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
function validQuantity(value, code) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) fail(code);
  return round2(number);
}
export function readNestedRollGuard({ roll, rollId, ledgerAvailable, movements = [] } = {}) {
  if (!roll || typeof roll !== "object" || Array.isArray(roll) ||
      typeof rollId !== "string" || !rollId.trim() || roll.id !== rollId) {
    fail("roll_guard_identity_invalid");
  }
  const ledger = validQuantity(ledgerAvailable, "roll_guard_ledger_balance_invalid");
  const fields = ["available", "revision", "lastMovementId"];
  const present = fields.filter(field => Object.prototype.hasOwnProperty.call(roll, field));
  if (present.length !== 0 && present.length !== fields.length) fail("roll_guard_tuple_incomplete");
  if (present.length === 0) return Object.freeze({
    available: ledger, revision: 0, lastMovementId: "", legacy: true
  });
  const available = validQuantity(roll.available, "roll_guard_available_invalid");
  if (Math.abs(available - ledger) > 0.01) fail("roll_guard_ledger_mismatch");
  if (!Number.isSafeInteger(roll.revision) || roll.revision < 1) fail("roll_guard_revision_invalid");
  if (typeof roll.lastMovementId !== "string") fail("roll_guard_last_movement_invalid");
  if (roll.lastMovementId && !movements.some(item => item?.id === roll.lastMovementId)) {
    fail("roll_guard_last_movement_not_in_history");
  }
  if (!roll.lastMovementId && movements.length) fail("roll_guard_last_movement_missing");
  return Object.freeze({
    available, revision: roll.revision, lastMovementId: roll.lastMovementId, legacy: false
  });
}
export function advanceNestedRollGuard({ guard, movement, materialId, rollId } = {}) {
  if (!guard || typeof guard !== "object" || !movement || typeof movement !== "object" ||
      typeof materialId !== "string" || !materialId.trim() ||
      typeof rollId !== "string" || !rollId.trim()) fail("roll_guard_transition_input_invalid");
  if (movement.mid !== materialId || movement.rid !== rollId ||
      typeof movement.id !== "string" || !movement.id.trim() ||
      !["in", "out", "adj"].includes(movement.t)) fail("roll_guard_movement_invalid");
  const quantity = Number(movement.q);
  if (!Number.isFinite(quantity) || quantity === 0 ||
      (movement.t !== "adj" && quantity <= 0)) fail("roll_guard_movement_quantity_invalid");
  if (!Number.isSafeInteger(guard.revision) || guard.revision < 0 ||
      !Number.isFinite(guard.available) || guard.available < 0 ||
      typeof guard.lastMovementId !== "string") fail("roll_guard_state_invalid");
  const delta = movement.t === "in" ? quantity : movement.t === "out" ? -quantity : quantity;
  const available = round2(guard.available + delta);
  if (available < 0) fail("roll_guard_insufficient_stock");
  if (guard.lastMovementId === movement.id) fail("roll_guard_duplicate_movement");
  return Object.freeze({ available, revision: guard.revision + 1, lastMovementId: movement.id });
}
