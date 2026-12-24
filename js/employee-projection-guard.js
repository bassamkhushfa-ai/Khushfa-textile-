'use strict';

/* Pure validation for employee-facing shared-store payloads.
   Prototype only: no Firebase access and no production runtime integration. */
const FORBIDDEN_KEYS = new Set([
  'cost', 'costs', 'purchasecost', 'purchasecosts', 'purchaseprice',
  'purchaseprices', 'suppliercost', 'supplierprice', 'profit', 'profits',
  'grossprofit', 'netprofit', 'margin', 'margins', 'rollcost',
  'materialcost', 'landedcost', 'costsnapshot', 'finance', 'privatefinance'
]);

function normalizedKey(key) {
  return String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function assertEmployeeSafe(value, path = '
  if (value === null || typeof value !== 'object') return true;
  if (seen.has(value)) throw new Error('CYCLIC_PAYLOAD');
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertEmployeeSafe(item, path + '[' + index + ']', seen, supplierContext));
  } else {
    for (const [key, child] of Object.entries(value)) {
      const normalized = normalizedKey(key);
      if (FORBIDDEN_KEYS.has(normalized) ||
          (supplierContext && ['amount', 'total', 'balance', 'paid'].includes(normalized)) ||
          /^(buy|purchase|supplier)(cost|price|amount)$/.test(normalized) ||
          /^(profit|margin)(amount|value|total)?$/.test(normalized)) {
        throw new Error('EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN:' + path + '.' + key);
      }
      assertEmployeeSafe(child, path + '.' + key, seen, supplierContext || normalized === 'supplier');
    }
  }
  seen.delete(value);
  return true;
}

function validateEmployeeProjection(projection) {
  if (!projection || typeof projection !== 'object' || Array.isArray(projection)) {
    throw new Error('INVALID_PROJECTION');
  }
  assertEmployeeSafe(projection);
  return true;
}

module.exports = { validateEmployeeProjection };
, seen = new Set(), supplierContext = false) {
  if (value === null || typeof value !== 'object') return true;
  if (seen.has(value)) throw new Error('CYCLIC_PAYLOAD');
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertEmployeeSafe(item, path + '[' + index + ']', seen));
  } else {
    for (const [key, child] of Object.entries(value)) {
      const normalized = normalizedKey(key);
      if (FORBIDDEN_KEYS.has(normalized) ||
          /^(buy|purchase|supplier)(cost|price|amount)$/.test(normalized) ||
          /^(profit|margin)(amount|value|total)?$/.test(normalized)) {
        throw new Error('EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN:' + path + '.' + key);
      }
      assertEmployeeSafe(child, path + '.' + key, seen);
    }
  }
  seen.delete(value);
  return true;
}

function validateEmployeeProjection(projection) {
  if (!projection || typeof projection !== 'object' || Array.isArray(projection)) {
    throw new Error('INVALID_PROJECTION');
  }
  assertEmployeeSafe(projection);
  return true;
}

module.exports = { validateEmployeeProjection };
