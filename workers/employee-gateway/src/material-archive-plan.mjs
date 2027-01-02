const EPSILON = 0.0001;

function fail(code) { throw Object.assign(new Error(code), { code }); }
function safeId(value, code) {
  const id = String(value ?? "");
  if (!id || id.length > 120 || id.includes("/") || id.includes("|")) fail(code);
  return id;
}

/**
 * Pure preflight for archiving an entire material.
 * balances must be keyed by the canonical "materialId|rollId" identity.
 * Archived rolls are retained in history and are not re-archived.
 */
export function planMaterialArchive({ materialId, rolls, balances }) {
  const id = safeId(materialId, "invalid_material_archive_id");
  if (!Array.isArray(rolls) || !rolls.length) fail("material_archive_requires_rolls");
  if (!balances || typeof balances !== "object" || Array.isArray(balances)) {
    fail("material_archive_balances_required");
  }

  const seen = new Set();
  const activeRolls = [];
  for (const roll of rolls) {
    if (!roll || typeof roll !== "object") fail("invalid_material_archive_roll");
    const rollId = safeId(roll.id, "invalid_material_archive_roll_id");
    if (seen.has(rollId)) fail("duplicate_material_archive_roll");
    seen.add(rollId);
    if (roll.archived === true) continue;

    const key = id + "|" + rollId;
    if (!Object.prototype.hasOwnProperty.call(balances, key)) {
      fail("material_archive_roll_balance_missing");
    }
    const balance = balances[key];
    const available = Number(balance && balance.available);
    if (!Number.isFinite(available) || available < -EPSILON) {
      fail("material_archive_invalid_roll_balance");
    }
    if (Math.abs(available) > EPSILON) fail("material_archive_stock_not_zero");
    activeRolls.push(Object.freeze({ materialId: id, rollId, available: 0 }));
  }

  return Object.freeze({
    materialId: id,
    rollIds: Object.freeze(activeRolls.map(item => item.rollId)),
    rolls: Object.freeze(activeRolls),
    archivedRollCount: rolls.filter(roll => roll && roll.archived === true).length,
    activeRollCount: activeRolls.length
  });
}
