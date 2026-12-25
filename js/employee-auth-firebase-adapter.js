'use strict';

/* Firebase-specific membership bridge for the auth-first controller.
   All SDK instances are injected from the shared Firebase singleton. */
const { createEmployeeAuthController } = require('./employee-auth-controller');
const { createEmployeeInvitationFirestoreAdapter } =
  require('./employee-invitation-firestore-adapter');

function createEmployeeFirebaseAuthController(options) {
  options = options || {};
  const { db, auth, authSdk, firestoreSdk } = options;
  if (!db || !auth || !authSdk || !firestoreSdk) {
    throw new TypeError('db, auth, authSdk and firestoreSdk are required');
  }
  for (const name of ['doc', 'getDoc']) {
    if (typeof firestoreSdk[name] !== 'function') {
      throw new TypeError('firestoreSdk.' + name + ' is required');
    }
  }

  const resolveStoreId = options.resolveStoreId || ((user, inviteContext) =>
    inviteContext && typeof inviteContext.storeId === 'string'
      ? inviteContext.storeId : user.uid);

  async function resolveMembership(user, storeId) {
    const current = auth.currentUser;
    if (!current || current.uid !== user.uid) throw new Error('AUTH_SESSION_MISMATCH');
    if (current.emailVerified !== true) throw new Error('AUTH_EMAIL_UNVERIFIED');
    const ref = firestoreSdk.doc(db, 'stores', storeId, 'members', user.uid);
    const snap = await firestoreSdk.getDoc(ref);
    if (!snap || snap.exists() !== true) return null;
    const member = snap.data();
    return member && typeof member === 'object' ? member : null;
  }

  function createInvitationAdapter(user, storeId) {
    return createEmployeeInvitationFirestoreAdapter({
      db,
      auth,
      sdk: firestoreSdk,
      session: {
        uid: user.uid,
        email: user.email,
        storeId,
        role: 'employee',
        emailVerified: user.emailVerified === true,
        membershipActive: false
      },
      now: options.now
    });
  }

  return createEmployeeAuthController({
    auth,
    authSdk,
    inviteContext: options.inviteContext || null,
    resolveStoreId,
    resolveMembership,
    createInvitationAdapter,
    onState: options.onState,
    onAuthorized: options.onAuthorized
  });
}

function createManagerInvitationAdapter(options) {
  options = options || {};
  const { db, auth, firestoreSdk, session } = options;
  return createEmployeeInvitationFirestoreAdapter({
    db, auth, sdk: firestoreSdk, session,
    createId: options.createId,
    now: options.now
  });
}

module.exports = {
  createEmployeeFirebaseAuthController,
  createManagerInvitationAdapter
};
