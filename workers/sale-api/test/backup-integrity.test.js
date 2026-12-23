import test from "node:test";
import assert from "node:assert/strict";
import { createBackupIntegrityReceipt, verifyBackupIntegrityReceipt } from "../src/backup-integrity.js";

const snapshot = () => ({
  stkg:[{id:"g1",name:"Group"}],
  stk:[{id:"m1",gid:"g1",rolls:[{id:"r1",warehouse:"1",open:"12"}]}],
  mov:[],
  sal:[],
  pur:[]
});

test("creates a deterministic content receipt without claiming storage or restore verification", () => {
  const first = createBackupIntegrityReceipt({snapshot:snapshot(),exportLabel:"test-export"});
  const reordered = {pur:[],sal:[],mov:[],stk:snapshot().stk,stkg:snapshot().stkg};
  const second = createBackupIntegrityReceipt({snapshot:reordered,exportLabel:"test-export"});
  assert.equal(first.sha256, second.sha256);
  assert.equal(first.format, "khushfa-kapp-backup-integrity-v1");
  assert.equal(first.collectionCounts.stk, 1);
  assert.equal(first.storageVerified, false);
  assert.equal(first.restoreTested, false);
  assert.ok(first.canonicalUtf8Bytes > 0);
});

test("detects changed backup content", () => {
  const original = snapshot();
  const receipt = createBackupIntegrityReceipt({snapshot:original,exportLabel:"test-export"});
  const changed = snapshot();
  changed.stk[0].rolls[0].open = "99";
  const result = verifyBackupIntegrityReceipt({snapshot:changed,receipt});
  assert.equal(result.valid, false);
  assert.equal(result.code, "backup_content_mismatch");
});

test("accepts unchanged content and reports collection counts", () => {
  const data = snapshot();
  const receipt = createBackupIntegrityReceipt({snapshot:data,exportLabel:"test-export"});
  const result = verifyBackupIntegrityReceipt({snapshot:data,receipt});
  assert.equal(result.valid, true);
  assert.equal(result.collectionCounts.stk, 1);
  assert.equal(result.collectionCounts.sal, 0);
  assert.equal(result.storageVerified, false);
  assert.equal(result.restoreTested, false);
});

test("rejects malformed snapshots, labels, and non-JSON values", () => {
  assert.throws(() => createBackupIntegrityReceipt({snapshot:null,exportLabel:"x"}), {code:"backup_snapshot_required"});
  assert.throws(() => createBackupIntegrityReceipt({snapshot:snapshot(),exportLabel:""}), {code:"backup_export_label_required"});
  assert.throws(() => createBackupIntegrityReceipt({snapshot:{stk:"not-array"},exportLabel:"x"}), {code:"backup_collection_must_be_array"});
  assert.throws(() => createBackupIntegrityReceipt({snapshot:{stk:[{bad:NaN}]},exportLabel:"x"}), {code:"backup_contains_non_finite_number"});
});

test("fails closed for malformed receipt", () => {
  assert.deepEqual(verifyBackupIntegrityReceipt({snapshot:snapshot(),receipt:{format:"wrong",sha256:"x"}}),
    {valid:false,code:"invalid_backup_receipt"});
});
