'use strict';

/* Explicit employee-safe allowlist for legacy inventory materials and rolls.
   Purchase costs and unknown fields are intentionally excluded. */

const MATERIAL_FIELDS = Object.freeze([
  'id', 'gid', 'name', 'num', 'warehouse', 'open',
  'ws', 'rt', 'min', 'external'
]);
const ROLL_FIELDS = Object.freeze(['id', 'name', 'open', 'warehouse']);

function copyScalarFields(source, fields, label) {
  const output = {};
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
    const value = source[field];
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
      output[field] = value;
    } else {
      throw new Error('INVALID_EMPLOYEE_INVENTORY_FIELD:' + label + ':' + field);
    }
  }
  return output;
}

function projectEmployeeInventory(records) {
  if (!Array.isArray(records)) throw new Error('INVENTORY_RECORDS_REQUIRED');
  return records.map((material, index) => {
    if (!material || typeof material !== 'object' || Array.isArray(material)) {
      throw new Error('INVALID_EMPLOYEE_MATERIAL:' + index);
    }
    const result = copyScalarFields(material, MATERIAL_FIELDS, 'material:' + index);
    if (result.id == null || String(result.id).trim() === '') {
      throw new Error('EMPLOYEE_MATERIAL_ID_REQUIRED:' + index);
    }
    if (Object.prototype.hasOwnProperty.call(material, 'rolls')) {
      if (!Array.isArray(material.rolls)) {
        throw new Error('INVALID_EMPLOYEE_ROLLS:' + index);
      }
      result.rolls = material.rolls.map((roll, rollIndex) => {
        if (!roll || typeof roll !== 'object' || Array.isArray(roll)) {
          throw new Error('INVALID_EMPLOYEE_ROLL:' + index + ':' + rollIndex);
        }
        const projected = copyScalarFields(roll, ROLL_FIELDS, 'roll:' + index + ':' + rollIndex);
        if (projected.id == null || String(projected.id).trim() === '') {
          throw new Error('EMPLOYEE_ROLL_ID_REQUIRED:' + index + ':' + rollIndex);
        }
        return projected;
      });
    }
    return result;
  });
}

module.exports = { MATERIAL_FIELDS, ROLL_FIELDS, projectEmployeeInventory };
