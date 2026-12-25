'use strict';

/* Auth-first controller for manager and invited employee sessions.
   No business module or sync starts here; it emits a verified session only
   after email verification and an active Firestore membership are confirmed. */
const { normalizeEmail } = require('./employee-invitations');

function createEmployeeAuthController(options) {
  options = options || {};
  const { auth, authSdk } = options;
  if (!auth || !authSdk) throw new TypeError('auth and authSdk are required');
  for (const name of ['signInWithEmailAndPassword', 'createUserWithEmailAndPassword', 'sendEmailVerification', 'reload', 'signOut']) {
    if (typeof authSdk[name] !== 'function') throw new TypeError('authSdk.' + name + ' is required');
  }
  for (const name of ['resolveStoreId', 'resolveMembership', 'createInvitationAdapter', 'onState']) {
    if (typeof options[name] !== 'function') throw new TypeError(name + ' callback is required');
  }

  const inviteContext = options.inviteContext || null;
  let generation = 0;
  let unsubscribe = null;
  let pendingUid = null;
  let pendingPromise = null;
  let current = Object.freeze({ state: 'idle', uid: null, role: null, storeId: null, session: null, error: null });

  function publish(state, user, session, error) {
    current = Object.freeze({
      state,
      uid: user && user.uid || null,
      role: session && session.role || null,
      storeId: session && session.storeId || null,
      session: session || null,
      error: error ? String(error.code || error.message || error) : null
    });
    options.onState(current);
    return current;
  }

  function validMembership(user, storeId, member) {
    if (!member || member.uid !== user.uid ||
        normalizeEmail(member.email) !== normalizeEmail(user.email) ||
        member.active !== true ||
        (member.role !== 'manager' && member.role !== 'employee')) return false;
    if (member.role === 'manager' && storeId !== user.uid) return false;
    return true;
  }

  async function authorizeOnce(user, ticket) {
    publish('checking-email', user, null);
    await authSdk.reload(user);
    if (ticket !== generation) return current;
    const refreshed = auth.currentUser || null;
    if (!refreshed || refreshed.uid !== user.uid) {
      return publish('access-denied', user, null, 'AUTH_SESSION_MISMATCH');
    }
    if (refreshed.emailVerified !== true) return publish('email-unverified', refreshed, null);
    if (!refreshed.email) return publish('access-denied', refreshed, null, 'AUTH_EMAIL_REQUIRED');

    publish('checking-membership', refreshed, null);
    const storeId = await options.resolveStoreId(refreshed, inviteContext);
    if (ticket !== generation) return current;
    if (typeof storeId !== 'string' || !storeId.trim()) {
      return publish('store-id-required', refreshed, null);
    }

    let member = await options.resolveMembership(refreshed, storeId);
    if (ticket !== generation) return current;

    if (!member && inviteContext &&
        inviteContext.storeId === storeId && typeof inviteContext.inviteId === 'string' &&
        inviteContext.inviteId.trim()) {
      publish('accepting-invitation', refreshed, null);
      const adapter = options.createInvitationAdapter(refreshed, storeId);
      await adapter.acceptInvite({ storeId, inviteId: inviteContext.inviteId });
      if (ticket !== generation) return current;
      member = await options.resolveMembership(refreshed, storeId);
      if (ticket !== generation) return current;
    }

    if (!validMembership(refreshed, storeId, member)) {
      return publish('access-denied', refreshed, null, 'ACTIVE_MEMBERSHIP_REQUIRED');
    }

    const session = Object.freeze({
      uid: refreshed.uid,
      email: normalizeEmail(refreshed.email),
      storeId,
      role: member.role,
      emailVerified: true,
      membershipActive: true,
      legacyManager: member.legacyManager === true
    });
    if (typeof options.onAuthorized === 'function') await options.onAuthorized(session);
    if (ticket !== generation) return current;
    return publish('ready', refreshed, session);
  }

  function authorize(user) {
    if (!user || !user.uid) {
      generation++;
      pendingUid = null;
      pendingPromise = null;
      return Promise.resolve(publish('signed-out', null, null));
    }
    if (pendingUid === user.uid && pendingPromise) return pendingPromise;
    const ticket = ++generation;
    pendingUid = user.uid;
    pendingPromise = authorizeOnce(user, ticket).catch(error => {
      if (ticket !== generation) return current;
      return publish('error', user, null, error);
    }).finally(() => {
      if (pendingUid === user.uid && ticket === generation) {
        pendingUid = null;
        pendingPromise = null;
      }
    });
    return pendingPromise;
  }

  async function signIn(email, password) {
    if (typeof email !== 'string' || !email.trim() ||
        typeof password !== 'string' || !password) throw new Error('EMAIL_AND_PASSWORD_REQUIRED');
    publish('signing-in', null, null);
    const credential = await authSdk.signInWithEmailAndPassword(auth, normalizeEmail(email), password);
    return authorize(credential && credential.user || auth.currentUser);
  }

  async function createManagerAccount(email, password) {
    if (inviteContext) throw new Error('MANAGER_SETUP_NOT_AVAILABLE_FROM_EMPLOYEE_INVITATION');
    if (typeof email !== 'string' || !email.trim() ||
        typeof password !== 'string' || password.length < 6) {
      throw new Error('VALID_EMAIL_AND_PASSWORD_REQUIRED');
    }
    const normalized = normalizeEmail(email);
    publish('creating-manager-account', null, null);
    const credential = await authSdk.createUserWithEmailAndPassword(auth, normalized, password);
    const user = credential && credential.user || auth.currentUser;
    if (!user || !user.uid || normalizeEmail(user.email) !== normalized) {
      throw new Error('MANAGER_AUTH_ACCOUNT_REQUIRED');
    }
    await authSdk.sendEmailVerification(user);
    return publish('verification-sent', user, null);
  }

  async function createEmployeeAccount(email, password) {
    if (!inviteContext || typeof inviteContext.storeId !== 'string' ||
        typeof inviteContext.inviteId !== 'string') throw new Error('VALID_EMPLOYEE_INVITATION_REQUIRED');
    if (typeof email !== 'string' || !email.trim() ||
        typeof password !== 'string' || password.length < 6) {
      throw new Error('VALID_EMAIL_AND_PASSWORD_REQUIRED');
    }
    const normalized = normalizeEmail(email);
    publish('creating-employee-account', null, null);
    const credential = await authSdk.createUserWithEmailAndPassword(auth, normalized, password);
    const user = credential && credential.user || auth.currentUser;
    if (!user || !user.uid) throw new Error('EMPLOYEE_AUTH_ACCOUNT_REQUIRED');
    await authSdk.sendEmailVerification(user);
    publish('verification-sent', user, null);
    return current;
  }

  async function resetPassword(email) {
    if (typeof email !== 'string' || !email.trim()) throw new Error('EMAIL_REQUIRED_FOR_PASSWORD_RESET');
    if (typeof authSdk.sendPasswordResetEmail !== 'function') throw new Error('PASSWORD_RESET_NOT_AVAILABLE');
    await authSdk.sendPasswordResetEmail(auth, normalizeEmail(email));
    return publish('password-reset-sent', null, null);
  }

  async function resendVerification() {
    const user = auth.currentUser;
    if (!user || !user.uid) throw new Error('AUTH_REQUIRED');
    if (user.emailVerified === true) return authorize(user);
    await authSdk.sendEmailVerification(user);
    return publish('verification-sent', user, null);
  }

  async function refreshVerification() {
    const user = auth.currentUser;
    if (!user || !user.uid) throw new Error('AUTH_REQUIRED');
    await authSdk.reload(user);
    const refreshed = auth.currentUser || user;
    return authorize(refreshed);
  }

  async function signOut() {
    generation++;
    pendingUid = null;
    pendingPromise = null;
    await authSdk.signOut(auth);
    return publish('signed-out', null, null);
  }

  function start() {
    if (unsubscribe) return;
    if (typeof authSdk.onAuthStateChanged !== 'function') {
      throw new TypeError('authSdk.onAuthStateChanged is required to start');
    }
    let initialAuthState = true;
    publish('waiting-auth', null, null);
    unsubscribe = authSdk.onAuthStateChanged(auth, user => {
      if (initialAuthState) {
        initialAuthState = false;
        // Firebase restores a persisted user automatically on page load.
        // Do not run membership checks or start the store runtime until the
        // person explicitly submits the sign-in form. Keep the Firebase
        // session intact so valid credentials can re-authorize it safely.
        publish(user ? 'idle' : 'signed-out', null, null);
        return;
      }
      authorize(user);
    });
  }

  function stop() {
    generation++;
    pendingUid = null;
    pendingPromise = null;
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    return publish('stopped', null, null);
  }

  return Object.freeze({
    start,
    stop,
    signIn,
    createEmployeeAccount,
    createManagerAccount,
    resetPassword,
    resendVerification,
    refreshVerification,
    signOut,
    authorize,
    status: () => current
  });
}

module.exports = { createEmployeeAuthController };
