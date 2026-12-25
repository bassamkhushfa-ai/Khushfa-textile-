'use strict';

/* Coverage audit between live KAPP.snap() collections and employee views. */
const KAPP_COLLECTIONS = Object.freeze([
  'jobs', 'fabs', 'cats', 'whs', 'whf', 'inv', 'invg',
  'stk', 'stkg', 'mov', 'sal', 'pur'
]);

const LEGACY_TO_EMPLOYEE_VIEW = Object.freeze({
  jobs: 'jobs',
  fabs: 'fabs',
  cats: 'cats',
  whs: 'whs',
  whf: 'whf',
  inv: 'inv',
  invg: 'invg',
  stk: 'inventory',
  stkg: 'stkg',
  mov: 'movements',
  sal: 'sales'
});

const EMPLOYEE_VIEW_COLLECTIONS = Object.freeze([
  ...Object.values(LEGACY_TO_EMPLOYEE_VIEW),
  'customerAccounts'
]);

function inspectKappSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('KAPP_SNAPSHOT_REQUIRED');
  }
  const missingSnapshotCollections = KAPP_COLLECTIONS.filter(name => {
    if (name === 'jobs') return !snapshot.jobs || typeof snapshot.jobs !== 'object' || Array.isArray(snapshot.jobs);
    return !Array.isArray(snapshot[name]);
  });
  const unsupportedOperationalCollections = KAPP_COLLECTIONS.filter(name =>
    name !== 'pur' && !Object.prototype.hasOwnProperty.call(LEGACY_TO_EMPLOYEE_VIEW, name)
  );
  return Object.freeze({
    compatibleSnapshotShape: missingSnapshotCollections.length === 0,
    missingSnapshotCollections: Object.freeze(missingSnapshotCollections),
    supportedLegacyCollections: Object.freeze(Object.keys(LEGACY_TO_EMPLOYEE_VIEW)),
    unsupportedOperationalCollections: Object.freeze(unsupportedOperationalCollections),
    managerOnlyCollections: Object.freeze(['pur']),
    employeeViewCollections: EMPLOYEE_VIEW_COLLECTIONS
  });
}

function assertCompleteEmployeeRuntimeCoverage(snapshot) {
  const report = inspectKappSnapshot(snapshot);
  if (!report.compatibleSnapshotShape) throw new Error('KAPP_SNAPSHOT_INCOMPLETE');
  if (report.unsupportedOperationalCollections.length) {
    throw new Error('EMPLOYEE_RUNTIME_COLLECTION_COVERAGE_INCOMPLETE:' +
      report.unsupportedOperationalCollections.join(','));
  }
  return report;
}

module.exports = {
  KAPP_COLLECTIONS,
  EMPLOYEE_VIEW_COLLECTIONS,
  LEGACY_TO_EMPLOYEE_VIEW,
  inspectKappSnapshot,
  assertCompleteEmployeeRuntimeCoverage
};
