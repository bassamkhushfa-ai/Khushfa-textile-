'use strict';

/* Employee-visible customer identity only.
   Balances, opening amounts, payments, notes and ledger data are never copied. */
function projectEmployeeCustomerIdentity(records) {
  if (!Array.isArray(records)) throw new Error('CUSTOMER_ACCOUNTS_REQUIRED');
  const seenIds = new Set();
  const seenKeys = new Set();
  return records.map((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new Error('INVALID_EMPLOYEE_CUSTOMER_ACCOUNT:' + index);
    }
    if (record.id == null || String(record.id).trim() === '') {
      throw new Error('EMPLOYEE_CUSTOMER_ACCOUNT_ID_REQUIRED:' + index);
    }
    if (record.customerKey == null || !String(record.customerKey).trim()) {
      throw new Error('EMPLOYEE_CUSTOMER_KEY_REQUIRED:' + index);
    }
    if (typeof record.cust !== 'string' || !record.cust.trim()) {
      throw new Error('EMPLOYEE_CUSTOMER_NAME_REQUIRED:' + index);
    }
    const id = String(record.id);
    const key = String(record.customerKey);
    if (seenIds.has(id)) throw new Error('DUPLICATE_EMPLOYEE_CUSTOMER_ACCOUNT_ID:' + id);
    if (seenKeys.has(key)) throw new Error('DUPLICATE_EMPLOYEE_CUSTOMER_KEY:' + key);
    seenIds.add(id);
    seenKeys.add(key);
    const output = { id: record.id, customerKey: record.customerKey, name: record.cust.trim() };
    if (record.phone != null && String(record.phone).trim()) output.phone = String(record.phone).trim();
    return output;
  });
}

module.exports = { projectEmployeeCustomerIdentity };
