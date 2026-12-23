import { createHash } from "node:crypto";

function canonicalJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw Object.assign(new Error("backup_contains_non_finite_number"), { code: "backup_contains_non_finite_number" });
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw Object.assign(new Error("backup_contains_non_plain_object"), { code: "backup_contains_non_plain_object" });
    }
    const keys = Object.keys(value).sort();
    return "{" + keys.map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  throw Object.assign(new Error("backup_contains_non_json_value"), { code: "backup_contains_non_json_value" });
}

function digest(snapshot) {
  return createHash("sha256").update(canonicalJson(snapshot), "utf8").digest("hex");
}

function collectionCounts(snapshot) {
  const keys = ["stkg", "stk", "mov", "sal", "pur"];
  const counts = {};
  for (const key of keys) {
    if (snapshot[key] !== undefined && !Array.isArray(snapshot[key])) {
      throw Object.assign(new Error("backup_collection_must_be_array:" + key), { code: "backup_collection_must_be_array" });
    }
    counts[key] = Array.isArray(snapshot[key]) ? snapshot[key].length : 0;
  }
  return counts;
}

/**
 * Create a content-integrity receipt for a JSON-exported legacy KAPP snapshot.
 * This does not export, upload, encrypt, or persist the backup.
 */
export function createBackupIntegrityReceipt({ snapshot, exportLabel }) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw Object.assign(new Error("backup_snapshot_required"), { code: "backup_snapshot_required" });
  }
  const label = String(exportLabel || "").trim();
  if (!label || label.length > 160) {
    throw Object.assign(new Error("backup_export_label_required"), { code: "backup_export_label_required" });
  }
  const counts = collectionCounts(snapshot);
  const canonical = canonicalJson(snapshot);
  return Object.freeze({
    format: "khushfa-kapp-backup-integrity-v1",
    exportLabel: label,
    sha256: createHash("sha256").update(canonical, "utf8").digest("hex"),
    canonicalUtf8Bytes: Buffer.byteLength(canonical, "utf8"),
    collectionCounts: counts,
    contentOnly: true,
    storageVerified: false,
    restoreTested: false
  });
}

/** Verify content against a previously generated receipt; never mutates input. */
export function verifyBackupIntegrityReceipt({ snapshot, receipt }) {
  if (!receipt || receipt.format !== "khushfa-kapp-backup-integrity-v1" ||
      !/^[a-f0-9]{64}$/.test(String(receipt.sha256 || ""))) {
    return { valid: false, code: "invalid_backup_receipt" };
  }
  try {
    const canonical = canonicalJson(snapshot);
    const actualHash = digest(snapshot);
    const actualCounts = collectionCounts(snapshot);
    const actualBytes = Buffer.byteLength(canonical, "utf8");
    const countsMatch = JSON.stringify(actualCounts) === JSON.stringify(receipt.collectionCounts);
    return {
      valid: actualHash === receipt.sha256 && actualBytes === receipt.canonicalUtf8Bytes && countsMatch,
      code: actualHash === receipt.sha256 && actualBytes === receipt.canonicalUtf8Bytes && countsMatch
        ? "backup_content_matches_receipt" : "backup_content_mismatch",
      sha256: actualHash,
      canonicalUtf8Bytes: actualBytes,
      collectionCounts: actualCounts,
      storageVerified: false,
      restoreTested: false
    };
  } catch (error) {
    return { valid: false, code: error.code || "invalid_backup_snapshot" };
  }
}
