'use strict';

/*
 * Composition root for role-aware store sync prototypes.
 * Firebase SDK, Auth and Firestore instances are injected by the caller.
 * This module does not initialize Firebase or connect itself to the app.
 */
const { createEmployeeStoreSyncCoordinator } = require('./employee-store-sync-coordinator');
const { createEmployeeViewPublisher } = require('./employee-view-publisher');
const { createEmployeeFirestoreReadAdapter } = require('./employee-firestore-read-adapter');
const { createManagerOperationalReadAdapter } = require('./manager-operational-read-adapter');
const { adaptLegacySnapshot } = require('./legacy-snapshot-adapter');
const { createEmployeeViewPublicationPlan } = require('./employee-view-publication-plan');

function createEmployeeStoreSync(options) {
  options = options || {};
  const { session, db, auth, sdk } = options;
  if (!session || typeof session.email !== 'string' || !session.email.trim()) {
    throw new Error('VERIFIED_SESSION_EMAIL_REQUIRED');
  }
  if (!db || !auth || !sdk) throw new TypeError('db, auth and sdk are required');

  if (session.role === 'manager') {
    const publisher = createEmployeeViewPublisher({ db, auth, sdk, session });
    const operationalReader = createManagerOperationalReadAdapter({ db, auth, sdk, session });
    return createEmployeeStoreSyncCoordinator({
      session, publisher, operationalReader,
      adaptSnapshot: options.adaptSnapshot || adaptLegacySnapshot,
      buildPublicationPlan: options.buildPublicationPlan || createEmployeeViewPublicationPlan
    });
  }

  if (session.role === 'employee') {
    const reader = createEmployeeFirestoreReadAdapter({ db, auth, sdk, session });
    return createEmployeeStoreSyncCoordinator({ session, reader });
  }

  throw new Error('STORE_SYNC_ROLE_INVALID');
}

module.exports = { createEmployeeStoreSync };
