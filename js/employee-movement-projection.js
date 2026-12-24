'use strict';

/* Explicit employee-safe allowlist for operational stock movements. */

const MOVEMENT_FIELDS = Object.freeze(['id', 'mid', 'rid', 't', 'q', 'ts', 'd']);
const MOVEMENT_TYPES = new Set(['in', 'out', 'adj']);

function projectEmployeeMovements(records) {
  if (!Array.isArray(records)) throw new Error('MOVEMENTS_REQUIRED');
  return records.map((movement, index) => {
    if (!movement || typeof movement !== 'object' || Array.isArray(movement)) {
      throw new Error('INVALID_EMPLOYEE_MOVEMENT:' + index);
    }
    const result = {};
    for (const field of MOVEMENT_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(movement, field)) continue;
      const value = movement[field];
      if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
        result[field] = value;
      } else {
        throw new Error('INVALID_EMPLOYEE_MOVEMENT_FIELD:' + field);
      }
    }
    if (result.id == null || String(result.id).trim() === '') {
      throw new Error('EMPLOYEE_MOVEMENT_ID_REQUIRED:' + index);
    }
    if (result.mid == null || String(result.mid).trim() === '') {
      throw new Error('EMPLOYEE_MOVEMENT_MATERIAL_REQUIRED:' + index);
    }
    if (!MOVEMENT_TYPES.has(result.t)) {
      throw new Error('INVALID_EMPLOYEE_MOVEMENT_TYPE:' + index);
    }
    if (result.q == null || !Number.isFinite(Number(result.q))) {
      throw new Error('INVALID_EMPLOYEE_MOVEMENT_QUANTITY:' + index);
    }
    return result;
  });
}

module.exports = { MOVEMENT_FIELDS, MOVEMENT_TYPES, projectEmployeeMovements };
