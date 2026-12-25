'use strict';

/*
 * Converts a fully-loaded employee-safe legacy projection into the keyed
 * payload expected by KAPP.applyRemote(). It is pure and deliberately refuses
 * incomplete collection coverage. Purchases are always an empty map.
 */
const ARRAY_COLLECTIONS = Object.freeze([
  'fabs', 'cats', 'whs', 'whf', 'inv', 'invg', 'stk', 'stkg', 'mov', 'sal'
]);
const REQUIRED_EMPLOYEE_COLLECTIONS = Object.freeze([
  'jobs', ...ARRAY_COLLECTIONS, 'customerAccounts'
]);

function assertRecordId(record, collection) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      record.id == null || !String(record.id).trim() || String(record.id).includes('/')) {
    throw new Error('EMPLOYEE_KAPP_RECORD_ID_INVALID:' + collection);
  }
  return String(record.id);
}

function keyed(records, collection) {
  if (!Array.isArray(records)) throw new Error('EMPLOYEE_KAPP_COLLECTION_REQUIRED:' + collection);
  const out = {};
  for (const record of records) {
    const id = assertRecordId(record, collection);
    if (Object.hasOwn(out, id)) throw new Error('EMPLOYEE_KAPP_DUPLICATE_ID:' + collection + ':' + id);
    out[id] = record;
  }
  return out;
}

function createEmployeeKappRemotePayload(collections) {
  if (!collections || typeof collections !== 'object' || Array.isArray(collections)) {
    throw new Error('EMPLOYEE_KAPP_COLLECTIONS_REQUIRED');
  }
  for (const name of REQUIRED_EMPLOYEE_COLLECTIONS) {
    if (!Object.hasOwn(collections, name)) throw new Error('EMPLOYEE_KAPP_COLLECTION_MISSING:' + name);
  }
  if (!collections.jobs || typeof collections.jobs !== 'object' || Array.isArray(collections.jobs)) {
    throw new Error('EMPLOYEE_KAPP_JOBS_INVALID');
  }
  const jobs = {};
  for (const [id, record] of Object.entries(collections.jobs)) {
    if (!record || typeof record !== 'object' || Array.isArray(record) ||
        String(record.id == null ? id : record.id) !== id) {
      throw new Error('EMPLOYEE_KAPP_JOB_INVALID:' + id);
    }
    jobs[id] = record;
  }

  const payload = { jobs };
  for (const name of ARRAY_COLLECTIONS) payload[name] = keyed(collections[name], name);

  // The legacy UI expects customerAccount entries in its sal ledger. Only
  // identity fields are reconstructed; no balance, opening amount or payment.
  const accounts = keyed(collections.customerAccounts, 'customerAccounts');
  for (const [id, account] of Object.entries(accounts)) {
    if (typeof account.customerKey !== 'string' || typeof account.name !== 'string') {
      throw new Error('EMPLOYEE_KAPP_CUSTOMER_IDENTITY_INVALID:' + id);
    }
    const identity = {
      id: account.id,
      type: 'customerAccount',
      customerKey: account.customerKey,
      cust: account.name
    };
    if (account.phone != null) identity.phone = account.phone;
    if (Object.hasOwn(payload.sal, id)) throw new Error('EMPLOYEE_KAPP_CUSTOMER_ID_COLLISION:' + id);
    payload.sal[id] = identity;
  }

  // Purchases and all private finance are intentionally absent to employees.
  payload.pur = {};
  payload.open = {};
  return Object.freeze(payload);
}

module.exports = {
  ARRAY_COLLECTIONS,
  REQUIRED_EMPLOYEE_COLLECTIONS,
  createEmployeeKappRemotePayload
};
