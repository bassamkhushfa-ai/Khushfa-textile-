'use strict';

/*
 * Injected Firebase Web SDK adapter prototype.
 * This module performs no initialization and is not imported by the app.
 * Firestore Security Rules remain authoritative for every operation.
 */

const { createStoreSyncContract } = require('./store-sync-contract');
const { createEmployeeStoreWritePlan } = require('./employee-store-write-plan');

function createEmployeeFirestoreAdapter(options) {
  options = options || {};
  const { db, auth, sdk, session } = options;
  if (!db || !auth || !sdk) throw new TypeError('db, auth and sdk are required');
  for (const name of ['doc', 'getDoc', 'writeBatch']) {
    if (typeof sdk[name] !== 'function') throw new TypeError('sdk.' + name + ' is required');
  }

  const contract = createStoreSyncContract(session);
  if (contract.session.role !== 'employee') throw new Error('EMPLOYEE_ADAPTER_ROLE_REQUIRED');

  function assertAuthIdentity() {
    const user = auth.currentUser;
    if (!user || user.uid !== contract.session.uid) throw new Error('AUTH_SESSION_MISMATCH');
    if (user.emailVerified !== true) throw new Error('AUTH_EMAIL_UNVERIFIED');
    if (typeof user.email !== 'string' ||
        user.email.toLowerCase() !== String(session.email || '').toLowerCase()) {
      throw new Error('AUTH_EMAIL_MISMATCH');
    }
    return user;
  }

  async function verifyMembership() {
    const user = assertAuthIdentity();
    const ref = sdk.doc(db, 'stores', contract.session.storeId, 'members', contract.session.uid);
    const snapshot = await sdk.getDoc(ref);
    if (!snapshot || snapshot.exists() !== true) throw new Error('MEMBERSHIP_NOT_FOUND');
    const member = snapshot.data();
    if (!member || member.uid !== user.uid ||
        String(member.email || '').toLowerCase() !== user.email.toLowerCase() ||
        member.role !== 'employee' || member.active !== true) {
      throw new Error('MEMBERSHIP_NOT_ACTIVE_EMPLOYEE');
    }
    assertAuthIdentity();
    return Object.freeze({ uid: user.uid, storeId: contract.session.storeId, role: 'employee' });
  }

  async function commitWritePlan(writePlan) {
    await verifyMembership();
    if (!writePlan || writePlan.mode !== 'employee-store-write-plan' ||
        writePlan.executed !== false || writePlan.storeId !== contract.session.storeId ||
        !Array.isArray(writePlan.writes)) {
      throw new Error('EMPLOYEE_WRITE_PLAN_INVALID');
    }

    const documents = writePlan.writes.map(item => {
      if (!item || typeof item.path !== 'string' || !item.data ||
          typeof item.data !== 'object' || Array.isArray(item.data)) {
        throw new Error('EMPLOYEE_WRITE_ENTRY_INVALID');
      }
      return { path: item.path, data: item.data };
    });
    const rebuilt = createEmployeeStoreWritePlan(session, {
      mode: 'employee-store-document-projection',
      storeId: contract.session.storeId,
      readOnly: true,
      writesPerformed: 0,
      documents
    });
    if (rebuilt.writes.length !== writePlan.writes.length ||
        rebuilt.writes.some((item, index) => item.operation !== writePlan.writes[index].operation)) {
      throw new Error('EMPLOYEE_WRITE_PLAN_OPERATION_MISMATCH');
    }

    // Re-check the client identity immediately before building the atomic batch.
    assertAuthIdentity();
    const batch = sdk.writeBatch(db);
    for (const item of rebuilt.writes) {
      const ref = sdk.doc(db, item.path);
      batch.set(ref, item.data);
    }
    // A create-only priceEdits rule rejects overwriting an existing history entry.
    await batch.commit();
    return Object.freeze({
      committed: true,
      storeId: contract.session.storeId,
      writeCount: rebuilt.writes.length
    });
  }

  return Object.freeze({
    session: contract.session,
    verifyMembership: verifyMembership,
    commitWritePlan: commitWritePlan
  });
}

module.exports = { createEmployeeFirestoreAdapter };
