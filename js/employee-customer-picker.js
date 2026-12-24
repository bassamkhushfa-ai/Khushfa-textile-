'use strict';

/*
 * Pure employee customer picker input adapter.
 * Accepts projected identity records only; never derives choices from legacy sal.
 */
const ALLOWED_KEYS = new Set(['id', 'customerKey', 'name', 'phone']);

function buildEmployeeCustomerChoices(records) {
  if (!Array.isArray(records)) throw new Error('CUSTOMER_IDENTITIES_REQUIRED');
  const seen = new Set();
  return Object.freeze(records.map(record => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new Error('INVALID_CUSTOMER_IDENTITY');
    }
    for (const key of Object.keys(record)) {
      if (!ALLOWED_KEYS.has(key)) throw new Error('CUSTOMER_IDENTITY_FIELD_NOT_ALLOWED:' + key);
    }
    const id = String(record.id == null ? '' : record.id).trim();
    const customerKey = String(record.customerKey == null ? '' : record.customerKey).trim();
    const name = String(record.name == null ? '' : record.name).trim();
    const phone = String(record.phone == null ? '' : record.phone).trim();
    if (!id || !customerKey || !name) throw new Error('CUSTOMER_IDENTITY_REQUIRED_FIELDS');
    if (seen.has(customerKey)) throw new Error('DUPLICATE_CUSTOMER_IDENTITY:' + customerKey);
    seen.add(customerKey);
    return Object.freeze(phone
      ? { id, customerKey, name, phone }
      : { id, customerKey, name });
  }));
}

module.exports = { buildEmployeeCustomerChoices };
