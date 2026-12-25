'use strict';

/*
 * Read-only employee Firestore adapter prototype.
 * Reads only approved store-scoped collections and validates every returned
 * document again in the client. Firestore Rules remain authoritative.
 */
const { createStoreSyncContract } = require('./store-sync-contract');
const { validateEmployeeProjection } = require('./employee-projection-guard');
const { projectEmployeeJob } = require('./employee-job-projection');

const SCHEMAS = {
  cats: { fields: ['id','name','cust'], required: ['id'], idField: 'id' },
  whf: { fields: ['id','name'], required: ['id','name'], idField: 'id' },
  whs: { fields: ['id','fid','name','num','m'], required: ['id','fid'], idField: 'id' },
  invg: { fields: ['id','name'], required: ['id','name'], idField: 'id' },
  inv: { fields: ['id','gid','name','m'], required: ['id','gid'], idField: 'id' },
  fabs: { fields: ['id','cust','phone','items','name','num','meters','date'], required: ['id','items'], idField: 'id' },
  jobs: { fields: ['id','payload'], required: ['id','payload'], idField: 'id' },
  sales: { fields: ['id','no','ts','d','cust','customerKey','phone','kind','type','currency','disc','paid','note','void','rollerJobId'], required: ['id','no','ts'], idField: 'id' },
  lines: { fields: ['mid','rid','name','num','roll','external','q','p'], required: ['name','q','p'] },
  priceEdits: { fields: ['lineIndex','item','oldPrice','newPrice','at'], required: ['lineIndex','oldPrice','newPrice','at'] },
  inventory: { fields: ['id','gid','name','num','warehouse','open','ws','rt','min','external'], required: ['id','name'], idField: 'id' },
  rolls: { fields: ['id','name','open','warehouse'], required: ['id','name'], idField: 'id' },
  movements: { fields: ['id','mid','rid','t','q','ts','d'], required: ['id','mid','t','q'], idField: 'id' },
  customerAccounts: { fields: ['id','customerKey','name','phone'], required: ['id','customerKey','name'], idField: 'id' }
};

function validateDocument(kind, id, data) {
  const schema = SCHEMAS[kind];
  if (!schema || !data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('EMPLOYEE_READ_DOCUMENT_INVALID');
  }
  if (kind === 'jobs') {
    if (data.id !== id || typeof data.payload !== 'string') {
      throw new Error('EMPLOYEE_JOB_DOCUMENT_INVALID');
    }
    let parsed;
    try { parsed = JSON.parse(data.payload); } catch (_) {
      throw new Error('EMPLOYEE_JOB_DOCUMENT_INVALID');
    }
    const job = projectEmployeeJob(parsed);
    if (job.id !== id || JSON.stringify(job) !== JSON.stringify(parsed)) {
      throw new Error('EMPLOYEE_JOB_DOCUMENT_INVALID');
    }
    return Object.freeze({ id, data: job });
  }
  validateEmployeeProjection(data);
  const keys = Object.keys(data);
  if (keys.some(key => !schema.fields.includes(key) ||
      !(data[key] === null || ['string', 'number', 'boolean'].includes(typeof data[key]))) ||
      schema.required.some(key => !Object.hasOwn(data, key) || data[key] == null)) {
    throw new Error('EMPLOYEE_READ_SCHEMA_INVALID');
  }
  if (schema.idField && String(data[schema.idField]) !== id) {
    throw new Error('EMPLOYEE_READ_DOCUMENT_ID_MISMATCH');
  }
  if (kind === 'fabs') {
    let items;
    try { items = JSON.parse(data.items); } catch (_) {
      throw new Error('EMPLOYEE_FAB_ITEMS_INVALID');
    }
    if (!Array.isArray(items) || items.some(item => !item || typeof item !== 'object' ||
        Array.isArray(item) || Object.keys(item).some(key => !['name','num','meters'].includes(key)) ||
        Object.values(item).some(value => !(value === null || ['string','number','boolean'].includes(typeof value))))) {
      throw new Error('EMPLOYEE_FAB_ITEMS_INVALID');
    }
  }
  if (kind === 'customerAccounts' &&
      (typeof data.customerKey !== 'string' || typeof data.name !== 'string' ||
       (Object.hasOwn(data, 'phone') && typeof data.phone !== 'string'))) {
    throw new Error('EMPLOYEE_CUSTOMER_IDENTITY_INVALID');
  }
  return Object.freeze({ id, data: Object.freeze({ ...data }) });
}

function createEmployeeFirestoreReadAdapter(options) {
  options = options || {};
  const { db, auth, sdk, session } = options;
  if (!db || !auth || !sdk) throw new TypeError('db, auth and sdk are required');
  for (const name of ['doc', 'getDoc', 'collection', 'getDocs']) {
    if (typeof sdk[name] !== 'function') throw new TypeError('sdk.' + name + ' is required');
  }
  const contract = createStoreSyncContract(session);
  if (contract.session.role !== 'employee') throw new Error('EMPLOYEE_READ_ADAPTER_ROLE_REQUIRED');

  function assertAuth() {
    const user = auth.currentUser;
    if (!user || user.uid !== contract.session.uid) throw new Error('AUTH_SESSION_MISMATCH');
    if (user.emailVerified !== true) throw new Error('AUTH_EMAIL_UNVERIFIED');
    if (String(user.email || '').toLowerCase() !== String(session.email || '').toLowerCase()) {
      throw new Error('AUTH_EMAIL_MISMATCH');
    }
    return user;
  }

  async function verifyMembership() {
    const user = assertAuth();
    const ref = sdk.doc(db, 'stores', contract.session.storeId, 'members', user.uid);
    const snap = await sdk.getDoc(ref);
    if (!snap || snap.exists() !== true) throw new Error('MEMBERSHIP_NOT_FOUND');
    const member = snap.data();
    if (!member || member.uid !== user.uid ||
        String(member.email || '').toLowerCase() !== user.email.toLowerCase() ||
        member.role !== 'employee' || member.active !== true) {
      throw new Error('MEMBERSHIP_NOT_ACTIVE_EMPLOYEE');
    }
    assertAuth();
    return true;
  }

  async function list(kind, parentId) {
    if (!Object.hasOwn(SCHEMAS, kind)) throw new Error('EMPLOYEE_READ_COLLECTION_NOT_APPROVED');
    await verifyMembership();
    let ref;
    if (kind === 'lines' || kind === 'priceEdits' || kind === 'rolls') {
      if (typeof parentId !== 'string' || !parentId.trim() || parentId.includes('/')) {
        throw new Error('EMPLOYEE_READ_PARENT_ID_INVALID');
      }
      const parentView = kind === 'rolls' ? 'inventory' : 'sales';
      ref = sdk.collection(db, 'stores', contract.session.storeId,
        'employeeViews', parentView, 'items', parentId, kind);
    } else {
      ref = sdk.collection(db, 'stores', contract.session.storeId,
        'employeeViews', kind, 'items');
    }
    const result = await sdk.getDocs(ref);
    assertAuth();
    const rows = [];
    result.forEach(snap => rows.push(validateDocument(kind, snap.id, snap.data())));
    return Object.freeze(rows);
  }

  async function get(kind, id, parentId) {
    if (!Object.hasOwn(SCHEMAS, kind)) throw new Error('EMPLOYEE_READ_COLLECTION_NOT_APPROVED');
    if (typeof id !== 'string' || !id.trim() || id.includes('/')) {
      throw new Error('EMPLOYEE_READ_DOCUMENT_ID_INVALID');
    }
    await verifyMembership();
    let ref;
    if (kind === 'lines' || kind === 'priceEdits' || kind === 'rolls') {
      if (typeof parentId !== 'string' || !parentId.trim() || parentId.includes('/')) {
        throw new Error('EMPLOYEE_READ_PARENT_ID_INVALID');
      }
      const parentView = kind === 'rolls' ? 'inventory' : 'sales';
      ref = sdk.doc(db, 'stores', contract.session.storeId,
        'employeeViews', parentView, 'items', parentId, kind, id);
    } else {
      ref = sdk.doc(db, 'stores', contract.session.storeId,
        'employeeViews', kind, 'items', id);
    }
    const snap = await sdk.getDoc(ref);
    assertAuth();
    if (!snap || snap.exists() !== true) return null;
    return validateDocument(kind, snap.id, snap.data());
  }

  return Object.freeze({ verifyMembership, list, get });
}

module.exports = { SCHEMAS, validateDocument, createEmployeeFirestoreReadAdapter };
