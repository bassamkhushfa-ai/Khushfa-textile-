/**
 * Fail-closed online-only policy for Employee V1.
 * These checks are intentionally pure: the Worker adapter must obtain
 * verified identity, owner settings and sync state from trusted sources.
 */
function reject(code, status = 409) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  throw error;
}

export function requireOnlineRequest({ requestOnline, ownerOnlineOnly }) {
  if (requestOnline !== true) reject("internet_connection_required", 503);
  if (ownerOnlineOnly !== true) reject("employee_online_mode_not_enabled", 403);
  return true;
}

export function requireFreshOwnerSyncLease({
  enabled,
  lastSuccessfulSyncAt,
  now,
  maxAgeMs = 30000,
  pendingWrites = 0,
  ownerDeviceOnline
}) {
  if (enabled !== true) reject("employee_gateway_disabled", 403);
  if (ownerDeviceOnline !== true) reject("manager_device_offline", 503);
  if (!Number.isSafeInteger(lastSuccessfulSyncAt) || !Number.isSafeInteger(now) ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 1000 ||
      now < lastSuccessfulSyncAt || now - lastSuccessfulSyncAt > maxAgeMs) {
    reject("manager_sync_lease_expired", 503);
  }
  if (!Number.isSafeInteger(pendingWrites) || pendingWrites !== 0) {
    reject("manager_has_unsynced_changes", 409);
  }
  return true;
}

/**
 * Employee lease metadata must live outside users/{owner}: the installed
 * Firestore rules allow the owner client to write beneath users/{uid}.
 * This document is intended for service-account writes only.
 */
export function requireTrustedOwnerSyncLease({ ownerUid, settings, lease, now, maxAgeMs = 30000 }) {
  if (!settings || settings.employeeGatewayEnabled !== true) reject("employee_gateway_disabled", 403);
  if (settings.onlineOnly !== true) reject("employee_online_mode_not_enabled", 403);
  if (!lease || lease.ownerUid !== ownerUid || lease.enabled !== true) {
    reject("manager_sync_lease_unavailable", 503);
  }
  const settingsRevision = Number(settings.stockRevision);
  if (!Number.isSafeInteger(settingsRevision) || settingsRevision < 0 ||
      !Number.isSafeInteger(lease.stockRevision) || lease.stockRevision !== settingsRevision) {
    reject("manager_sync_revision_mismatch", 503);
  }
  requireFreshOwnerSyncLease({
    enabled: lease.enabled,
    ownerDeviceOnline: lease.ownerDeviceOnline,
    lastSuccessfulSyncAt: lease.lastSuccessfulSyncAt,
    now,
    maxAgeMs,
    pendingWrites: lease.pendingWrites
  });
  return true;
}

/**
 * Every stock-changing owner/employee operation must acquire the same
 * transaction lock. The caller must read the lock before writes and update
 * its revision in the same Firestore transaction as the legacy record.
 */
export function nextStockRevision(currentRevision) {
  if (!Number.isSafeInteger(currentRevision) || currentRevision < 0) {
    reject("invalid_stock_revision", 503);
  }
  if (currentRevision >= Number.MAX_SAFE_INTEGER) reject("stock_revision_exhausted", 503);
  return currentRevision + 1;
}
