import test from "node:test";
import assert from "node:assert/strict";
import { requireOnlineRequest, requireFreshOwnerSyncLease, nextStockRevision } from "../src/online-mode.mjs";

test("requires both a live request and explicit owner online-only mode", () => {
  assert.equal(requireOnlineRequest({ requestOnline: true, ownerOnlineOnly: true }), true);
  assert.throws(() => requireOnlineRequest({ requestOnline: false, ownerOnlineOnly: true }), { code: "internet_connection_required", status: 503 });
  assert.throws(() => requireOnlineRequest({ requestOnline: true, ownerOnlineOnly: false }), { code: "employee_online_mode_not_enabled", status: 403 });
});

test("accepts only a fresh successful manager sync lease with no pending writes", () => {
  assert.equal(requireFreshOwnerSyncLease({ enabled: true, ownerDeviceOnline: true, lastSuccessfulSyncAt: 100000, now: 120000, maxAgeMs: 30000, pendingWrites: 0 }), true);
  assert.throws(() => requireFreshOwnerSyncLease({ enabled: true, ownerDeviceOnline: false, lastSuccessfulSyncAt: 100000, now: 110000, pendingWrites: 0 }), { code: "manager_device_offline" });
  assert.throws(() => requireFreshOwnerSyncLease({ enabled: true, ownerDeviceOnline: true, lastSuccessfulSyncAt: 100000, now: 140001, maxAgeMs: 30000, pendingWrites: 0 }), { code: "manager_sync_lease_expired" });
  assert.throws(() => requireFreshOwnerSyncLease({ enabled: true, ownerDeviceOnline: true, lastSuccessfulSyncAt: 100000, now: 110000, pendingWrites: 1 }), { code: "manager_has_unsynced_changes" });
});

test("fails closed when gateway is disabled or lease metadata is malformed", () => {
  assert.throws(() => requireFreshOwnerSyncLease({ enabled: false, ownerDeviceOnline: true, lastSuccessfulSyncAt: 100000, now: 110000, pendingWrites: 0 }), { code: "employee_gateway_disabled" });
  assert.throws(() => requireFreshOwnerSyncLease({ enabled: true, ownerDeviceOnline: true, lastSuccessfulSyncAt: "100000", now: 110000, pendingWrites: 0 }), { code: "manager_sync_lease_expired" });
});

test("increments the shared stock revision monotonically", () => {
  assert.equal(nextStockRevision(0), 1);
  assert.equal(nextStockRevision(41), 42);
  assert.throws(() => nextStockRevision(-1), { code: "invalid_stock_revision" });
  assert.throws(() => nextStockRevision(Number.MAX_SAFE_INTEGER), { code: "stock_revision_exhausted" });
});
