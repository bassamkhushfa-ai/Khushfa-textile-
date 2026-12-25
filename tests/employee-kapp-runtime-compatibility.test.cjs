'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  KAPP_COLLECTIONS,
  inspectKappSnapshot,
  assertCompleteEmployeeRuntimeCoverage
} = require('../js/employee-kapp-runtime-compatibility');

function sampleKappSnapshot() {
  const snapshot = { jobs: {} };
  for (const name of KAPP_COLLECTIONS) if (name !== 'jobs') snapshot[name] = [];
  return snapshot;
}

test('live KAPP snapshot contract is represented by the compatibility audit', () => {
  const report = inspectKappSnapshot(sampleKappSnapshot());
  assert.equal(report.compatibleSnapshotShape, true);
  assert.deepEqual(report.missingSnapshotCollections, []);
});

test('runtime wiring is blocked while required employee operational collections are unsupported', () => {
  const report = inspectKappSnapshot(sampleKappSnapshot());
  assert.deepEqual(report.unsupportedOperationalCollections,
    ['jobs', 'fabs', 'cats', 'whs', 'whf', 'inv', 'invg', 'stkg']);
  assert.throws(
    () => assertCompleteEmployeeRuntimeCoverage(sampleKappSnapshot()),
    /EMPLOYEE_RUNTIME_COLLECTION_COVERAGE_INCOMPLETE/
  );
});

test('missing KAPP collections are reported instead of silently treated as empty', () => {
  const snapshot = sampleKappSnapshot();
  delete snapshot.stk;
  const report = inspectKappSnapshot(snapshot);
  assert.equal(report.compatibleSnapshotShape, false);
  assert.deepEqual(report.missingSnapshotCollections, ['stk']);
  assert.throws(() => assertCompleteEmployeeRuntimeCoverage(snapshot), /KAPP_SNAPSHOT_INCOMPLETE/);
});
