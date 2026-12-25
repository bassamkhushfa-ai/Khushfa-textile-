'use strict';

/* Firestore adapter for manual employee invitations.
   The manager membership must already exist; this module never creates or
   elevates a manager. Invitation acceptance updates the invite and creates
   the employee membership in one Firestore transaction. */
const { createInvitation, prepareAcceptance, normalizeEmail } =
  require('./employee-invitations');

function requiredString(value, code) {
  if (typeof value !== 'string' || !value.trim() || value.includes('/')) {
    throw new Error(code);
  }
  return value.trim();
}

function createEmployeeInvitationFirestoreAdapter(options) {
  options = options || {};
  const { db, auth, sdk, session } = options;
  if (!db || !auth || !sdk) throw new TypeError('db, auth and sdk are required');
  for (const name of ['doc', 'getDoc', 'collection', 'getDocs', 'runTransaction', 'Timestamp']) {
    if (!sdk[name]) throw new TypeError('sdk.' + name + ' is required');
  }
  const managerSessionReady = !!(session && session.role === 'manager' && session.uid &&
      session.storeId && session.uid === session.storeId &&
      session.emailVerified === true && session.membershipActive === true);
  const now = typeof options.now === 'function' ? options.now : Date.now;

  function assertManagerSession() {
    if (!managerSessionReady) throw new Error('ACTIVE_STORE_MANAGER_SESSION_REQUIRED');
    if (typeof options.createId !== 'function') throw new Error('INVITE_ID_GENERATOR_REQUIRED');
  }

  function assertManagerAuth() {
    assertManagerSession();
    const user = auth.currentUser;
    if (!user || user.uid !== session.uid) throw new Error('AUTH_SESSION_MISMATCH');
    if (user.emailVerified !== true) throw new Error('AUTH_EMAIL_UNVERIFIED');
    if (normalizeEmail(user.email) !== normalizeEmail(session.email)) {
      throw new Error('AUTH_EMAIL_MISMATCH');
    }
    return user;
  }

  function timestamp(ms) {
    return sdk.Timestamp.fromMillis(ms);
  }

  async function verifyManagerMembership() {
    const user = assertManagerAuth();
    // Legacy owner sessions are authorized only for their own UID-scoped store;
    // Firestore candidate rules enforce the same restriction server-side.
    if (session.legacyManager === true && session.storeId === user.uid) return user;
    const ref = sdk.doc(db, 'stores', session.storeId, 'members', user.uid);
    const snap = await sdk.getDoc(ref);
    if (!snap || snap.exists() !== true) throw new Error('MANAGER_MEMBERSHIP_NOT_FOUND');
    const member = snap.data();
    if (!member || member.uid !== user.uid ||
        normalizeEmail(member.email) !== normalizeEmail(user.email) ||
        member.role !== 'manager' || member.active !== true) {
      throw new Error('ACTIVE_MANAGER_MEMBERSHIP_REQUIRED');
    }
    assertManagerAuth();
    return user;
  }

  async function createInvite(email) {
    const user = await verifyManagerMembership();
    const inviteId = requiredString(options.createId(), 'INVITE_ID_REQUIRED');
    const currentTime = Number(now());
    const invitation = createInvitation({
      storeId: session.storeId,
      managerUid: user.uid,
      managerRole: 'manager',
      managerActive: true,
      inviteId,
      email,
      now: currentTime
    });
    const inviteRef = sdk.doc(db, 'stores', session.storeId, 'invites', inviteId);
    await sdk.runTransaction(db, async transaction => {
      const existing = await transaction.get(inviteRef);
      if (existing && existing.exists()) throw new Error('INVITE_ID_ALREADY_EXISTS');
      assertManagerAuth();
      transaction.set(inviteRef, {
        ...invitation.record,
        createdAt: timestamp(invitation.record.createdAt),
        expiresAt: timestamp(invitation.record.expiresAt)
      });
    });
    return Object.freeze({
      storeId: session.storeId,
      inviteId,
      email: invitation.record.email,
      expiresAt: invitation.record.expiresAt
    });
  }

  async function acceptInvite(input) {
    input = input || {};
    const storeId = requiredString(input.storeId, 'STORE_ID_REQUIRED');
    const inviteId = requiredString(input.inviteId, 'INVITE_ID_REQUIRED');
    const user = auth.currentUser;
    if (!user || !user.uid) throw new Error('AUTH_REQUIRED');
    if (user.emailVerified !== true) throw new Error('EMAIL_NOT_VERIFIED');
    if (!user.email) throw new Error('AUTH_EMAIL_REQUIRED');
    const inviteRef = sdk.doc(db, 'stores', storeId, 'invites', inviteId);
    const memberRef = sdk.doc(db, 'stores', storeId, 'members', user.uid);
    // This per-user link is only a store-discovery hint. Runtime access is
    // always re-authorized against the live store membership document.
    const storeLinkRef = sdk.doc(db, 'users', user.uid, 'storeLinks', storeId);
    const currentTime = Number(now());

    return sdk.runTransaction(db, async transaction => {
      const inviteSnap = await transaction.get(inviteRef);
      const memberSnap = await transaction.get(memberRef);
      if (!inviteSnap || inviteSnap.exists() !== true) throw new Error('INVITATION_NOT_FOUND');
      if (memberSnap && memberSnap.exists()) throw new Error('MEMBERSHIP_ALREADY_EXISTS');
      const stored = inviteSnap.data();
      const expiresAt = stored.expiresAt && typeof stored.expiresAt.toMillis === 'function'
        ? stored.expiresAt.toMillis() : stored.expiresAt;
      const prepared = prepareAcceptance({
        user,
        storeId,
        inviteId,
        invitation: { ...stored, expiresAt },
        now: currentTime
      });
      const acceptedAt = timestamp(prepared.inviteUpdate.acceptedAt);
      transaction.update(inviteRef, {
        ...prepared.inviteUpdate,
        acceptedAt
      });
      transaction.set(memberRef, {
        ...prepared.membershipCreate,
        createdAt: timestamp(prepared.membershipCreate.createdAt)
      });
      transaction.set(storeLinkRef, {
        storeId,
        role: 'employee',
        active: true,
        createdAt: timestamp(prepared.membershipCreate.createdAt)
      });
      return Object.freeze({
        storeId,
        memberUid: user.uid,
        role: 'employee',
        active: true,
        atomic: true
      });
    });
  }

  async function listEmployees() {
    await verifyManagerMembership();
    const result = await sdk.getDocs(sdk.collection(db, 'stores', session.storeId, 'members'));
    const employees = [];
    result.forEach(snap => {
      const member = snap.data();
      if (member && member.role === 'employee') {
        employees.push(Object.freeze({
          uid: snap.id,
          email: member.email,
          active: member.active === true,
          createdAt: member.createdAt || null
        }));
      }
    });
    return Object.freeze(employees);
  }

  async function setEmployeeActive(memberUid, active) {
    const user = await verifyManagerMembership();
    const uid = requiredString(memberUid, 'MEMBER_UID_REQUIRED');
    if (typeof active !== 'boolean') throw new Error('EMPLOYEE_ACTIVE_FLAG_REQUIRED');
    const memberRef = sdk.doc(db, 'stores', session.storeId, 'members', uid);
    await sdk.runTransaction(db, async transaction => {
      const snap = await transaction.get(memberRef);
      if (!snap || snap.exists() !== true) throw new Error('EMPLOYEE_MEMBERSHIP_NOT_FOUND');
      const member = snap.data();
      if (member.uid !== uid || member.role !== 'employee') {
        throw new Error('EMPLOYEE_MEMBERSHIP_REQUIRED');
      }
      assertManagerAuth();
      transaction.update(memberRef, { active, updatedAt: timestamp(Number(now())) });
    });
    return Object.freeze({ uid, active, updatedBy: user.uid });
  }

  async function revokeInvite(inviteId) {
    await verifyManagerMembership();
    const id = requiredString(inviteId, 'INVITE_ID_REQUIRED');
    const ref = sdk.doc(db, 'stores', session.storeId, 'invites', id);
    await sdk.runTransaction(db, async transaction => {
      const snap = await transaction.get(ref);
      if (!snap || snap.exists() !== true) throw new Error('INVITATION_NOT_FOUND');
      if (snap.data().status !== 'pending') throw new Error('INVITATION_NOT_PENDING');
      assertManagerAuth();
      transaction.update(ref, {
        status: 'revoked',
        revokedAt: timestamp(Number(now()))
      });
    });
    return Object.freeze({ inviteId: id, status: 'revoked' });
  }

  return Object.freeze({
    verifyManagerMembership,
    createInvite,
    acceptInvite,
    listEmployees,
    setEmployeeActive,
    revokeInvite
  });
}

module.exports = { createEmployeeInvitationFirestoreAdapter };
