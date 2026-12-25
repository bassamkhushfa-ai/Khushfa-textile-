'use strict';

/*
 * Injected manager-side Firestore publisher prototype.
 * No Firebase initialization or automatic app integration.
 * Firestore Rules remain authoritative and require an active manager membership.
 */
const { validateDocument } = require('./employee-firestore-read-adapter');
const { projectEmployeeJob } = require('./employee-job-projection');

function validatePublicationPath(storeId, item) {
  if (!item || typeof item.path !== 'string' || !item.data ||
      typeof item.data !== 'object' || Array.isArray(item.data)) {
    throw new Error('EMPLOYEE_VIEW_PUBLICATION_ENTRY_INVALID');
  }
  const prefix = 'stores/' + storeId + '/employeeViews/';
  if (!item.path.startsWith(prefix)) throw new Error('EMPLOYEE_VIEW_PUBLICATION_SCOPE_INVALID');
  const parts = item.path.slice(prefix.length).split('/');
  if (parts.some(part => !part)) throw new Error('EMPLOYEE_VIEW_PUBLICATION_PATH_NOT_APPROVED');

  if (parts[0] === 'jobs' && parts[1] === 'items' && parts.length === 3) {
    if (item.operation !== 'set' || item.data.id !== parts[2] ||
        typeof item.data.payload !== 'string') {
      throw new Error('EMPLOYEE_JOB_PUBLICATION_INVALID');
    }
    let job;
    try { job = JSON.parse(item.data.payload); } catch (_) {
      throw new Error('EMPLOYEE_JOB_PUBLICATION_INVALID');
    }
    const safe = projectEmployeeJob(job);
    if (safe.id !== parts[2] || stableJson(safe) !== stableJson(job)) {
      throw new Error('EMPLOYEE_JOB_PUBLICATION_INVALID');
    }
    return;
  }
  if (parts[0] === 'fabs' && parts[1] === 'items' &&
      parts[3] === 'items' && parts.length === 5) {
    if (item.operation !== 'set') throw new Error('EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID');
    validateDocument('fabItems', parts[4], item.data);
    return;
  }
  if (['cats', 'whf', 'whs', 'invg', 'inv', 'stkg', 'fabs'].includes(parts[0]) &&
      parts[1] === 'items' && parts.length === 3) {
    if (item.operation !== 'set') throw new Error('EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID');
    validateDocument(parts[0], parts[2], item.data);
    return;
  }
  if (parts[0] === 'sales' && parts[1] === 'items' && parts.length === 3) {
    if (item.operation !== 'set') throw new Error('EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID');
    validateDocument('sales', parts[2], item.data);
    return;
  }
  if (parts[0] === 'sales' && parts[1] === 'items' &&
      parts[3] === 'lines' && parts.length === 5) {
    if (item.operation !== 'set') throw new Error('EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID');
    validateDocument('lines', parts[4], item.data);
    return;
  }
  if (parts[0] === 'sales' && parts[1] === 'items' &&
      parts[3] === 'priceEdits' && parts.length === 5) {
    if (item.operation !== 'create') throw new Error('EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID');
    validateDocument('priceEdits', parts[4], item.data);
    return;
  }
  if (parts[0] === 'inventory' && parts[1] === 'items' && parts.length === 3) {
    if (item.operation !== 'set') throw new Error('EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID');
    validateDocument('inventory', parts[2], item.data);
    return;
  }
  if (parts[0] === 'inventory' && parts[1] === 'items' &&
      parts[3] === 'rolls' && parts.length === 5) {
    if (item.operation !== 'set') throw new Error('EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID');
    validateDocument('rolls', parts[4], item.data);
    return;
  }
  if (parts[0] === 'movements' && parts[1] === 'items' && parts.length === 3) {
    if (item.operation !== 'set') throw new Error('EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID');
    validateDocument('movements', parts[2], item.data);
    return;
  }
  if (parts[0] === 'customerAccounts' && parts[1] === 'items' && parts.length === 3) {
    if (item.operation !== 'set') throw new Error('EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID');
    validateDocument('customerAccounts', parts[2], item.data);
    return;
  }
  throw new Error('EMPLOYEE_VIEW_PUBLICATION_PATH_NOT_APPROVED');
}

function stableJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ':' + stableJson(value[key])
    ).join(',') + '}';
  }
  return JSON.stringify(value);
}

function createEmployeeViewPublisher(options) {
  options = options || {};
  const { db, auth, sdk, session } = options;
  if (!db || !auth || !sdk) throw new TypeError('db, auth and sdk are required');
  for (const name of ['doc', 'getDoc', 'writeBatch']) {
    if (typeof sdk[name] !== 'function') throw new TypeError('sdk.' + name + ' is required');
  }
  if (!session || session.role !== 'manager') throw new Error('EMPLOYEE_VIEW_PUBLISHER_MANAGER_REQUIRED');

  function assertAuth() {
    const user = auth.currentUser;
    if (!user || user.uid !== session.uid) throw new Error('AUTH_SESSION_MISMATCH');
    if (user.emailVerified !== true) throw new Error('AUTH_EMAIL_UNVERIFIED');
    if (String(user.email || '').toLowerCase() !== String(session.email || '').toLowerCase()) {
      throw new Error('AUTH_EMAIL_MISMATCH');
    }
    return user;
  }

  async function verifyMembership() {
    const user = assertAuth();
    // The original single-owner app has no explicit members/{uid} document.
    // Keep this compatibility path restricted to the verified owner's UID store;
    // Firestore rules independently enforce the same legacy-owner boundary.
    if (session.legacyManager === true && session.storeId === user.uid) {
      assertAuth();
      return true;
    }
    const ref = sdk.doc(db, 'stores', session.storeId, 'members', user.uid);
    const snap = await sdk.getDoc(ref);
    if (!snap || snap.exists() !== true) throw new Error('MEMBERSHIP_NOT_FOUND');
    const member = snap.data();
    if (!member || member.uid !== user.uid ||
        String(member.email || '').toLowerCase() !== user.email.toLowerCase() ||
        member.role !== 'manager' || member.active !== true) {
      throw new Error('MEMBERSHIP_NOT_ACTIVE_MANAGER');
    }
    assertAuth();
    return true;
  }

  async function publish(plan) {
    await verifyMembership();
    if (!plan || plan.mode !== 'employee-view-publication-plan' ||
        plan.executed !== false || plan.storeId !== session.storeId ||
        !Array.isArray(plan.publications)) {
      throw new Error('EMPLOYEE_VIEW_PUBLICATION_PLAN_INVALID');
    }
    const seen = new Set();
    for (const item of plan.publications) {
      validatePublicationPath(session.storeId, item);
      if (seen.has(item.path)) throw new Error('DUPLICATE_EMPLOYEE_VIEW_PUBLICATION_PATH');
      seen.add(item.path);
    }

    // Append-only price history is immutable. Re-publication must skip an
    // identical existing entry and reject any attempt to alter its contents.
    const pending = [];
    let skippedExistingCount = 0;
    for (const item of plan.publications) {
      const ref = sdk.doc(db, item.path);
      if (item.operation === 'create') {
        const existing = await sdk.getDoc(ref);
        if (existing && existing.exists()) {
          if (stableJson(existing.data()) !== stableJson(item.data)) {
            throw new Error('EMPLOYEE_VIEW_IMMUTABLE_DOCUMENT_CONFLICT');
          }
          skippedExistingCount++;
          continue;
        }
      }
      pending.push({ ref, data: item.data });
    }

    assertAuth();
    if (pending.length) {
      const batch = sdk.writeBatch(db);
      for (const item of pending) batch.set(item.ref, item.data);
      await batch.commit();
    }
    return Object.freeze({
      published: true,
      storeId: session.storeId,
      writeCount: pending.length,
      skippedExistingCount
    });
  }

  return Object.freeze({ verifyMembership, publish });
}

module.exports = { validatePublicationPath, createEmployeeViewPublisher };
