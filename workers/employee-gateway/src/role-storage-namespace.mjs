/**
 * Role-scoped local storage access.
 *
 * The owner keeps the installed app's existing keys for compatibility.
 * Employee sessions are namespaced by verified UID and can never fall back
 * to unscoped owner keys. This helper does not decide a role; callers must
 * supply a role obtained from a trusted server response.
 */
const LEGACY_MANAGER_KEYS = new Set([
  "curtain-measure-form-v2",
  "khushfa-jobs-v1", "khushfa-fab-v1",
  "khushfa-cat-v1", "khushfa-wh-v1", "khushfa-whf-v1",
  "khushfa-inv-v1", "khushfa-invg-v1", "khushfa-wh-trash-v1",
  "khushfa-skm-v1", "khushfa-skg-v1", "khushfa-skv-v1",
  "khushfa-sks-v1", "khushfa-skp-v1",
  "khushfa-stock-usd-syp-rate", "khushfa-printed",
  "khushfa-lastbackup", "khushfa-sync-meta", "khushfa-sync-conflicts"
]);

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

function validUid(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

/**
 * @param {Storage} storage Web Storage-compatible adapter.
 * @param {{uid:string, role:"owner"|"employee", ownerUid:string}} identity
 */
export function createRoleStorage(storage, identity) {
  if (!storage || typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function" || typeof storage.removeItem !== "function") {
    fail("invalid_role_storage");
  }
  if (!identity || !validUid(identity.uid) || !validUid(identity.ownerUid)) {
    fail("invalid_role_identity");
  }
  if (identity.role !== "owner" && identity.role !== "employee") {
    fail("invalid_role");
  }
  if (identity.role === "owner" && identity.uid !== identity.ownerUid) {
    fail("owner_identity_mismatch");
  }
  if (identity.role === "employee" && identity.uid === identity.ownerUid) {
    fail("employee_identity_mismatch");
  }

  const prefix = identity.role === "employee"
    ? "khushfa:employee:" + identity.uid + ":"
    : null;

  function keyFor(key) {
    if (typeof key !== "string" || !key || key.length > 200) fail("invalid_storage_key");
    if (identity.role === "owner") {
      if (!LEGACY_MANAGER_KEYS.has(key)) fail("manager_storage_key_not_allowlisted");
      return key;
    }
    return prefix + key;
  }

  return Object.freeze({
    role: identity.role,
    uid: identity.uid,
    getItem(key) {
      return storage.getItem(keyFor(key));
    },
    setItem(key, value) {
      return storage.setItem(keyFor(key), String(value));
    },
    removeItem(key) {
      return storage.removeItem(keyFor(key));
    }
  });
}
