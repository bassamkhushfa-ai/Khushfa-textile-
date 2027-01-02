"use strict";

/*
 * Per-authenticated-user localStorage adapter.
 * Employees never fall back to unscoped legacy keys. Only a verified owner
 * session may copy the explicitly allow-listed legacy app keys into its own
 * namespace. Legacy keys are retained until a separate verified backup/
 * migration procedure permits cleanup.
 */
const LEGACY_APP_KEYS = Object.freeze([
  "curtain-measure-form-v2", "khushfa-jobs-v1", "khushfa-fab-v1",
  "khushfa-cat-v1", "khushfa-wh-v1", "khushfa-whf-v1",
  "khushfa-inv-v1", "khushfa-invg-v1", "khushfa-wh-trash-v1",
  "khushfa-notified", "khushfa-lastbackup", "khushfa-printed",
  "khushfa-skm-v1", "khushfa-skg-v1", "khushfa-skv-v1",
  "khushfa-sks-v1", "khushfa-skp-v1", "khushfa-sync-meta",
  "khushfa-sync-conflicts", "khushfa_items_v1",
  "khushfa_warehouses_v1", "khushfa_fx_new_syp_v1"
]);

function validSession(session) {
  return !!session && typeof session.uid === "string" &&
    session.uid.trim().length > 0 && !session.uid.includes("/") &&
    (session.role === "owner" || session.role === "employee") &&
    typeof session.workspaceId === "string" &&
    session.workspaceId.trim().length > 0 && !session.workspaceId.includes("/") &&
    (session.role !== "owner" || session.workspaceId === session.uid);
}

function createWorkspaceStorage({ storage, session } = {}) {
  if (!storage || typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function" || !validSession(session)) {
    throw new TypeError("verified_workspace_session_and_storage_required");
  }

  const uid = encodeURIComponent(session.uid.trim());
  const prefix = "khushfa:workspace-storage:v1:" + uid + ":";
  const migrationKey = prefix + "__legacy_owner_migration_v1__";
  const legacyKeys = new Set(LEGACY_APP_KEYS);

  if (session.role === "owner" && storage.getItem(migrationKey) !== "done") {
    LEGACY_APP_KEYS.forEach((key) => {
      const target = prefix + key;
      if (storage.getItem(target) === null) {
        const legacy = storage.getItem(key);
        if (legacy !== null) storage.setItem(target, legacy);
      }
    });
    storage.setItem(migrationKey, "done");
  }

  function scopedKey(key) {
    return prefix + String(key);
  }

  function scopedKeys() {
    const found = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(prefix)) found.push(key);
    }
    return found;
  }

  const adapter = {
    get length() { return scopedKeys().length; },
    key(index) {
      const key = scopedKeys()[Number(index)];
      return key === undefined ? null : key.slice(prefix.length);
    },
    getItem(key) { return storage.getItem(scopedKey(key)); },
    setItem(key, value) { storage.setItem(scopedKey(key), String(value)); },
    removeItem(key) { storage.removeItem(scopedKey(key)); },
    clear() { scopedKeys().forEach((key) => storage.removeItem(key)); }
  };

  Object.defineProperty(adapter, "workspaceSession", {
    enumerable: false,
    value: Object.freeze({
      uid: session.uid.trim(),
      workspaceId: session.workspaceId.trim(),
      role: session.role
    })
  });
  return Object.freeze(adapter);
}

function installWorkspaceStorageScope({ windowObject, session } = {}) {
  if (!windowObject || !windowObject.localStorage) {
    throw new TypeError("browser_local_storage_required");
  }
  const original = windowObject.localStorage;
  const adapter = createWorkspaceStorage({ storage: original, session });
  Object.defineProperty(windowObject, "localStorage", {
    configurable: true,
    enumerable: true,
    value: adapter
  });
  return Object.freeze({
    storage: adapter,
    restore() {
      Object.defineProperty(windowObject, "localStorage", {
        configurable: true,
        enumerable: true,
        value: original
      });
    }
  });
}

module.exports = {
  LEGACY_APP_KEYS,
  createWorkspaceStorage,
  installWorkspaceStorageScope,
  validSession
};
