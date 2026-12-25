'use strict';

const { createEmployeeStoreSync } = require('./employee-store-sync-factory');
const { createEmployeeKappRuntimeAdapter } = require('./employee-kapp-runtime-adapter');

/*
 * Composition root for an already-authorized session.
 * The caller must complete auth + active membership verification first.
 * This module never initializes Firebase or loads accounting scripts.
 */
function createEmployeeKappStoreRuntime(options) {
  options = options || {};
  const { session, db, auth, sdk, kapp, isSessionCurrent } = options;
  if (!session || session.emailVerified !== true ||
      session.membershipActive !== true ||
      !['manager', 'employee'].includes(session.role)) {
    throw new Error('AUTHORIZED_STORE_SESSION_REQUIRED');
  }
  if (!db || !auth || !sdk || !kapp ||
      typeof isSessionCurrent !== 'function') {
    throw new TypeError('db, auth, sdk, KAPP and session guard are required');
  }
  const sync = createEmployeeStoreSync({
    session, db, auth, sdk,
    adaptSnapshot: options.adaptSnapshot,
    buildPublicationPlan: options.buildPublicationPlan
  });
  return createEmployeeKappRuntimeAdapter({
    session, sync, kapp, isSessionCurrent
  });
}

module.exports = { createEmployeeKappStoreRuntime };
