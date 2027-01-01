/**
 * Manager-only invitation lifecycle adapter for deployed Firestore rules.
 * Employee acceptance is intentionally handled by a separate atomic batch:
 * invite -> accepted and members/{uid} -> created together.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();
const safeId = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const normalizeEmail = value => String(value ?? "").trim().toLowerCase();

export function createStoresEmployeeInvitationService(api, db, session, options = {}) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  for (const name of ["doc", "collection", "getDocs", "setDoc", "updateDoc", "serverTimestamp", "Timestamp"]) {
    if (typeof api?.[name] !== "function" && !(name === "Timestamp" && api?.Timestamp?.fromDate)) {
      fail("firestore_api_missing_" + name);
    }
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const invites = api.collection(db, "stores", storeId, "invites");
  const now = typeof options.now === "function" ? options.now : () => Date.now();

  async function createInvite({ email, expiresInDays = 7 } = {}) {
    const normalizedEmail = normalizeEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
      fail("invalid_employee_email");
    }
    const days = Number(expiresInDays);
    if (!Number.isInteger(days) || days < 1 || days > 30) fail("invalid_invite_expiry_days");
    const reference = api.doc(invites);
    const inviteId = safeId(reference.id, "invalid_invite_id");
    const expiresAt = api.Timestamp.fromDate(new Date(now() + days * 86400000));
    await api.setDoc(reference, {
      email: normalizedEmail,
      role: "employee",
      status: "pending",
      createdAt: api.serverTimestamp(),
      createdBy: session.uid,
      expiresAt
    });
    return Object.freeze({ inviteId, email: normalizedEmail, status: "pending", expiresAt });
  }

  async function listInvites() {
    const snapshot = await api.getDocs(invites);
    return Object.freeze((snapshot.docs || []).map(doc => {
      const data = doc.data() || {};
      const inviteId = safeId(doc.id, "invalid_invite_id");
      if (typeof data.email !== "string" || data.role !== "employee" ||
          !["pending", "accepted", "revoked"].includes(data.status)) {
        fail("employee_invitation_schema_invalid");
      }
      return Object.freeze({
        inviteId, email: normalizeEmail(data.email), status: data.status,
        expiresAt: data.expiresAt ?? null, createdAt: data.createdAt ?? null
      });
    }).sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))));
  }

  async function revokeInvite({ inviteId } = {}) {
    const id = safeId(inviteId, "invalid_invite_id");
    await api.updateDoc(api.doc(db, "stores", storeId, "invites", id), {
      status: "revoked",
      revokedAt: api.serverTimestamp()
    });
    return Object.freeze({ inviteId: id, status: "revoked" });
  }

  return Object.freeze({ createInvite, listInvites, revokeInvite });
}
