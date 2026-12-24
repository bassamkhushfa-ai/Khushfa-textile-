'use strict';

/* Explicit employee-safe allowlist for stock group labels. */
function projectEmployeeStockGroups(records) {
  if (!Array.isArray(records)) throw new Error('STOCK_GROUPS_REQUIRED');
  const seen = new Set();
  return records.map((group, index) => {
    if (!group || typeof group !== 'object' || Array.isArray(group)) {
      throw new Error('INVALID_EMPLOYEE_STOCK_GROUP:' + index);
    }
    if (group.id == null || String(group.id).trim() === '') {
      throw new Error('EMPLOYEE_STOCK_GROUP_ID_REQUIRED:' + index);
    }
    if (typeof group.name !== 'string' || !group.name.trim()) {
      throw new Error('EMPLOYEE_STOCK_GROUP_NAME_REQUIRED:' + index);
    }
    const id = String(group.id);
    if (seen.has(id)) throw new Error('DUPLICATE_EMPLOYEE_STOCK_GROUP_ID:' + id);
    seen.add(id);
    return { id: group.id, name: group.name };
  });
}
module.exports = { projectEmployeeStockGroups };
