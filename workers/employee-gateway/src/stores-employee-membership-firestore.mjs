/**
 * Manager-only adapter for listing and activating/deactivating store employees.
 * Uses the deployed stores/{storeId}/members schema and changes only active
 * plus updatedAt, the only membership fields allowed to change by production rules.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeId = (value, code) => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
};
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();

export function createStoresEmployeeMembershipService(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  for (const name of ["doc", "collection", "where", "query", "getDocs", "updateDoc", "serverTimestamp"]) {
    if (typeof api?.[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const storeId = safeId(session.storeId, "invalid_store_id");
  const members = api.collection(db, "stores", storeId, "members");

  async function listEmployees() {
    const result = await api.getDocs(api.query(members, api.where("role", "==", "employee")));
    return Object.freeze((result.docs || []).map(snapshot => {
      const data = snapshot.data() || {};
      const uid = safeId(data.uid ?? snapshot.id, "invalid_employee_uid");
      if (uid !== snapshot.id || data.role !== "employee" ||
          typeof data.email !== "string" || !data.email.trim() ||
          typeof data.active !== "boolean") fail("employee_membership_schema_invalid");
      return Object.freeze({
        uid, email: data.email.trim(), active: data.active,
        createdAt: data.createdAt ?? null
      });
    }).sort((a, b) => a.email.localeCompare(b.email)));
  }

  async function setEmployeeActive({ uid, active } = {}) {
    const employeeUid = safeId(uid, "invalid_employee_uid");
    if (employeeUid === session.uid) fail("cannot_change_manager_membership");
    if (typeof active !== "boolean") fail("invalid_employee_active_state");
    const reference = api.doc(db, "stores", storeId, "members", employeeUid);
    await api.updateDoc(reference, {
      active,
      updatedAt: api.serverTimestamp()
    });
    return Object.freeze({ uid: employeeUid, active });
  }

  return Object.freeze({ listEmployees, setEmployeeActive });
}
