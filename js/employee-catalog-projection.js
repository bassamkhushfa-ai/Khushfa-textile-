'use strict';

/* Strict employee-safe projections for the legacy catalog and warehouse lists.
   Only fields rendered/edited by the current KAPP UI are allowed. */

const SCHEMAS = Object.freeze({
  cats: Object.freeze({ fields: ['id', 'name', 'cust'], required: ['id'] }),
  whf: Object.freeze({ fields: ['id', 'name'], required: ['id', 'name'] }),
  whs: Object.freeze({ fields: ['id', 'fid', 'name', 'num', 'm'], required: ['id', 'fid'] }),
  invg: Object.freeze({ fields: ['id', 'name'], required: ['id', 'name'] }),
  inv: Object.freeze({ fields: ['id', 'gid', 'name', 'm'], required: ['id', 'gid'] })
});

function projectEmployeeCatalog(records, collection) {
  const schema = SCHEMAS[collection];
  if (!schema) throw new Error('EMPLOYEE_CATALOG_COLLECTION_NOT_APPROVED');
  if (!Array.isArray(records)) throw new Error('EMPLOYEE_CATALOG_RECORDS_REQUIRED:' + collection);
  const seen = new Set();
  return records.map((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new Error('EMPLOYEE_CATALOG_RECORD_INVALID:' + collection + ':' + index);
    }
    for (const key of Object.keys(record)) {
      if (!schema.fields.includes(key)) {
        throw new Error('EMPLOYEE_CATALOG_FIELD_NOT_ALLOWED:' + collection + ':' + key);
      }
    }
    const out = {};
    for (const key of schema.fields) {
      if (!Object.hasOwn(record, key)) continue;
      const value = record[key];
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
        throw new Error('EMPLOYEE_CATALOG_FIELD_NOT_SCALAR:' + collection + ':' + key);
      }
      out[key] = value;
    }
    for (const key of schema.required) {
      if (out[key] == null || String(out[key]).trim() === '') {
        throw new Error('EMPLOYEE_CATALOG_REQUIRED_FIELD_MISSING:' + collection + ':' + key);
      }
    }
    const id = String(out.id);
    if (id.includes('/') || seen.has(id)) {
      throw new Error('EMPLOYEE_CATALOG_ID_INVALID_OR_DUPLICATE:' + collection + ':' + id);
    }
    seen.add(id);
    return Object.freeze(out);
  });
}

function projectEmployeeCatalogs(collections) {
  if (!collections || typeof collections !== 'object' || Array.isArray(collections)) {
    throw new Error('EMPLOYEE_CATALOG_COLLECTIONS_REQUIRED');
  }
  const out = {};
  for (const name of Object.keys(SCHEMAS)) out[name] = projectEmployeeCatalog(collections[name], name);
  return Object.freeze(out);
}

module.exports = { SCHEMAS, projectEmployeeCatalog, projectEmployeeCatalogs };
