/**
 * Validate and extract the legacy inventory snapshot from the installed app's
 * khushfa-measure JSON backup format. Pure function: no file, storage or network IO.
 */
const COLLECTIONS = ["cats","whs","whf","inv","invg","stk","stkg","mov","sal","pur"];

export function extractLegacySnapshotFromBackup(backup) {
  const fail = code => { throw Object.assign(new Error(code), { code }); };
  if (!backup || typeof backup !== "object" || Array.isArray(backup) ||
      backup.app !== "khushfa-measure" || backup.version !== 1) {
    fail("unsupported_khushfa_backup_format");
  }
  if (!backup.store || typeof backup.store !== "object" || Array.isArray(backup.store) ||
      !backup.store.jobs || typeof backup.store.jobs !== "object" || Array.isArray(backup.store.jobs)) {
    fail("invalid_backup_store");
  }
  for (const key of COLLECTIONS) {
    if (backup[key] !== undefined && !Array.isArray(backup[key])) {
      fail("backup_collection_must_be_array:" + key);
    }
  }
  if (backup.fabs !== undefined && !Array.isArray(backup.fabs)) fail("backup_collection_must_be_array:fabs");
  if (backup.photos !== undefined &&
      (!backup.photos || typeof backup.photos !== "object" || Array.isArray(backup.photos))) {
    fail("invalid_backup_photos");
  }
  const snapshot = {};
  for (const key of COLLECTIONS) snapshot[key] = Array.isArray(backup[key]) ? backup[key] : [];
  return Object.freeze({
    format: "khushfa-measure-v1",
    exportedAt: String(backup.date || ""),
    snapshot,
    counts: Object.fromEntries(COLLECTIONS.map(key => [key, snapshot[key].length])),
    jobsCount: Object.keys(backup.store.jobs).length,
    fabricsCustomersCount: Array.isArray(backup.fabs) ? backup.fabs.length : 0,
    photosIncluded: !!(backup.photos && Object.keys(backup.photos).length),
    readOnly: true
  });
}
