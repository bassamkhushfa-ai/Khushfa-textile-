import test from "node:test";
import assert from "node:assert/strict";
import { extractLegacySnapshotFromBackup } from "../src/backup-import.js";

function backup() {
  return {
    app:"khushfa-measure",version:1,date:"2026-12-23T08:00:00.000Z",
    store:{cur:"j1",jobs:{j1:{id:"j1"}}},
    fabs:[{id:"f1"}],cats:[],whs:[],whf:[],inv:[],invg:[],
    stk:[{id:"m1",rolls:[{id:"r1",warehouse:"1",open:"12"}]}],
    stkg:[{id:"g1"}],mov:[],sal:[],pur:[],photos:{p1:"base64"}
  };
}

test("extracts stock collections from the real installed-app backup envelope", () => {
  const result = extractLegacySnapshotFromBackup(backup());
  assert.equal(result.format,"khushfa-measure-v1");
  assert.equal(result.snapshot.stk[0].id,"m1");
  assert.equal(result.snapshot.stkg[0].id,"g1");
  assert.equal(result.counts.stk,1);
  assert.equal(result.jobsCount,1);
  assert.equal(result.fabricsCustomersCount,1);
  assert.equal(result.photosIncluded,true);
  assert.equal(result.readOnly,true);
});

test("supports optional empty collections without inventing records", () => {
  const data = backup();
  delete data.mov; delete data.sal; delete data.pur;
  const result = extractLegacySnapshotFromBackup(data);
  assert.deepEqual(result.snapshot.mov,[]);
  assert.deepEqual(result.snapshot.sal,[]);
  assert.deepEqual(result.snapshot.pur,[]);
});

test("rejects other formats and invalid collection shapes", () => {
  assert.throws(() => extractLegacySnapshotFromBackup({}),{code:"unsupported_khushfa_backup_format"});
  const bad = backup(); bad.stk = {};
  assert.throws(() => extractLegacySnapshotFromBackup(bad),{code:"backup_collection_must_be_array:stk"});
  const badStore = backup(); badStore.store.jobs = [];
  assert.throws(() => extractLegacySnapshotFromBackup(badStore),{code:"invalid_backup_store"});
});

test("does not mutate the supplied backup", () => {
  const data = backup();
  const before = JSON.stringify(data);
  extractLegacySnapshotFromBackup(data);
  assert.equal(JSON.stringify(data),before);
});
