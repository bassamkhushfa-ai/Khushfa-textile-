import test from "node:test";
import assert from "node:assert/strict";
import { createSyncMetadataPersistence } from "../src/sync-metadata-state.mjs";

test("records successful metadata persistence and clears pending state", () => {
  const values = new Map();
  const storage = { setItem(key, value) { values.set(key, value); } };
  const state = createSyncMetadataPersistence(storage, "sync-meta");
  assert.deepEqual(state.persist({ revision: 3 }), { ok: true, pending: false });
  assert.equal(state.pending, false);
  assert.equal(values.get("sync-meta"), '{"revision":3}');
});

test("keeps a failed local metadata write pending until a later retry succeeds", () => {
  let shouldFail = true;
  const values = new Map();
  const storage = { setItem(key, value) {
    if (shouldFail) throw new Error("quota_exceeded");
    values.set(key, value);
  }};
  const state = createSyncMetadataPersistence(storage, "sync-meta");
  assert.deepEqual(state.persist({ revision: 4 }), { ok: false, pending: true });
  assert.equal(state.pending, true);
  shouldFail = false;
  assert.deepEqual(state.persist({ revision: 4 }), { ok: true, pending: false });
  assert.equal(state.pending, false);
  assert.equal(values.get("sync-meta"), '{"revision":4}');
});

test("rejects a missing or invalid storage adapter", () => {
  assert.throws(() => createSyncMetadataPersistence(null, "sync-meta"), { code: "invalid_sync_metadata_storage" });
  assert.throws(() => createSyncMetadataPersistence({ setItem() {} }, ""), { code: "invalid_sync_metadata_storage" });
});
