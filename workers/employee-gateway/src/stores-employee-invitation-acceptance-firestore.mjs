/**
 * Atomically accepts a deployed employee invitation.
 * The invite transition and member creation are in one batch because the
 * Firestore rules authorize each side using existsAfter/getAfter.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const normalizeEmail = value => String(value ?? "").trim().toLowerCase();

export function createStoresEmployeeInvitationAcceptanceService(api, db, user, options = {}) {
  if (!user || typeof user.uid !== "string" || !user.uid.trim() ||
      user.emailVerified !== true || typeof user.email !== "string" || !user.email.trim()) {
    fail("verified_employee_account_required");
  }
  for (const name of ["doc", "getDoc", "writeBatch", "serverTimestamp", "setDoc"]) {
    if (typeof api?.[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const uid = safeId(user.uid, "invalid_employee_uid");
  const email = normalizeEmail(user.email);
  const now = typeof options.now === "function" ? options.now : () => Date.now();

  async function acceptInvite({ storeId, inviteId } = {}) {
    const ownerStoreId = safeId(storeId, "invalid_store_id");
    const id = safeId(inviteId, "invalid_invite_id");
    const inviteRef = api.doc(db, "stores", ownerStoreId, "invites", id);
    const inviteSnap = await api.getDoc(inviteRef);
    if (!inviteSnap.exists()) fail("employee_invitation_not_found");
    const invite = inviteSnap.data() || {};
    if (normalizeEmail(invite.email) !== email) fail("employee_invitation_email_mismatch");
    if (invite.role !== "employee" || invite.status !== "pending") fail("employee_invitation_not_pending");
    const expiresAt = invite.expiresAt && typeof invite.expiresAt.toMillis === "function"
      ? invite.expiresAt.toMillis()
      : invite.expiresAt && invite.expiresAt.date instanceof Date
        ? invite.expiresAt.date.getTime()
        : invite.expiresAt && Number.isFinite(invite.expiresAt.seconds)
          ? invite.expiresAt.seconds * 1000 : NaN;
    if (!Number.isFinite(expiresAt) || expiresAt <= now()) fail("employee_invitation_expired");

    const memberRef = api.doc(db, "stores", ownerStoreId, "members", uid);
    const locatorRef = api.doc(db, "users", uid, "storeAccess", "current");
    const batch = api.writeBatch(db);
    batch.update(inviteRef, {
      status: "accepted",
      acceptedBy: uid,
      acceptedAt: api.serverTimestamp()
    });
    batch.set(memberRef, {
      uid,
      email,
      role: "employee",
      active: true,
      inviteId: id,
      createdAt: api.serverTimestamp()
    });
    batch.set(locatorRef, { storeId: ownerStoreId, inviteId: id, updatedAt: api.serverTimestamp() });
    await batch.commit();
    return Object.freeze({ storeId: ownerStoreId, inviteId: id, uid, email, role: "employee" });
  }

  return Object.freeze({ acceptInvite });
}
