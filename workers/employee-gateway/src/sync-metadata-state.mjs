/**
 * Persistence checkpoint for the legacy browser sync metadata.
 * A failed localStorage write remains pending until a later retry succeeds.
 */
export function createSyncMetadataPersistence(storage, key) {
  if (!storage || typeof storage.setItem !== "function" || typeof key !== "string" || !key) {
    throw Object.assign(new Error("invalid_sync_metadata_storage"), { code: "invalid_sync_metadata_storage" });
  }
  let pending = false;
  return Object.freeze({
    persist(meta) {
      try {
        storage.setItem(key, JSON.stringify(meta));
        pending = false;
        return { ok: true, pending: false };
      } catch {
        pending = true;
        return { ok: false, pending: true };
      }
    },
    get pending() { return pending; }
  });
}
