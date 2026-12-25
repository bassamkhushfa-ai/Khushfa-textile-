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
  for (const name of ['doc', 'getDoc', 'collection', 'getDocs']) {
    if (typeof firestoreSdk[name] !== 'function') {
      throw new TypeError('firestoreSdk.' + name + ' is required');
    }
  }

  const resolveStoreId = options.resolveStoreId || (async (user, inviteContext) => {
    if (inviteContext && typeof inviteContext.storeId === 'string' &&
        inviteContext.storeId.trim()) return inviteContext.storeId;

    // Managers use their own UID as the store ID. Employees discover the
    // store from their own user-scoped link, then must pass live membership
    // verification below before any app or sync can start.
    const managerRef = firestoreSdk.doc(db, 'stores', user.uid, 'members', user.uid);
    const managerSnap = await firestoreSdk.getDoc(managerRef);
    if (managerSnap && managerSnap.exists() === true) {
      const manager = managerSnap.data();
      if (manager && manager.uid === user.uid && manager.role === 'manager') {
        return user.uid;
      }
    }

    const linksRef = firestoreSdk.collection(db, 'users', user.uid, 'storeLinks');
    const linksSnap = await firestoreSdk.getDocs(linksRef);
    const candidates = [];
    linksSnap.forEach(linkSnap => {
      const link = linkSnap.data();
      if (link && link.active === true &&
          typeof link.storeId === 'string' && link.storeId.trim()) {
        candidates.push(link.storeId);
      }
    });
    const unique = [...new Set(candidates)];
    if (unique.length === 1) return unique[0];
    // Backward compatibility: an authenticated account with no invitation
    // link owns only its UID-scoped legacy store. Firestore rules independently
    // restrict this fallback to that same UID and only while no member record exists.
    return unique.length === 0 && !inviteContext ? user.uid : null;
  });

  async function resolveMembership(user, storeId) {
    const current = auth.currentUser;
    if (!current || current.uid !== user.uid) throw new Error('AUTH_SESSION_MISMATCH');
    if (current.emailVerified !== true) throw new Error('AUTH_EMAIL_UNVERIFIED');
    const ref = firestoreSdk.doc(db, 'stores', storeId, 'members', user.uid);
    const snap = await firestoreSdk.getDoc(ref);
    if (!snap || snap.exists() !== true) {
      // The old manager data remains under users/{uid}; treat only the UID's
      // own store as a legacy manager until an explicit membership is created.
      if (storeId === user.uid) {
        return {
          uid: user.uid,
          email: user.email,
          role: 'manager',
          active: true,
          legacyManager: true
        };
      }
      return null;
    }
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
