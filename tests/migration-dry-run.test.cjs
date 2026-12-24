'use strict';
const assert = require('node:assert/strict');
const { buildDryRun } = require('../js/migration-dry-run');

const originalRecords = [{ id: 'sale-1', total: 120 }, { id: 'sale-2', total: 75 }];
const originalSnapshot = JSON.stringify(originalRecords);
const good = buildDryRun({ mappings: [{
  sourceName: 'legacy-sales',
  targetName: 'stores/storeA/sales',
  sourceRecords: originalRecords,
  project: record => [
    { id: record.id, data: { total: record.total } },
    { id: record.id + '-finance', data: { private: true } }
  ]
}]});
assert.equal(good.safeToReview, true);
assert.equal(good.writesPerformed, 0);
assert.equal(good.manifest[0].sourceCount, 2);
assert.equal(good.manifest[0].projectedDocumentCount, 4);
assert.ok(good.manifest[0].targetIds.includes('sale-1'));
assert.equal(JSON.stringify(originalRecords), originalSnapshot, 'dry run must not mutate source snapshots');

const missingId = buildDryRun({ mappings: [{
  sourceName: 'legacy',
  targetName: 'target',
  sourceRecords: [{ total: 10 }],
  project: r => [{ id: 'generated', data: r }]
}]});
assert.equal(missingId.safeToReview, false);
assert.ok(missingId.errors.some(e => e.code === 'SOURCE_ID_MISSING_OR_INVALID'));

const unmapped = buildDryRun({ mappings: [{
  sourceName: 'legacy',
  targetName: 'target',
  sourceRecords: [{ id: 'unknown' }],
  project: () => []
}]});
assert.ok(unmapped.errors.some(e => e.code === 'SOURCE_NOT_MAPPED'));

const collision = buildDryRun({ mappings: [
  { sourceName: 'a', targetName: 'same', sourceRecords: [{ id: '1' }], project: r => [{ id: r.id, data: {} }] },
  { sourceName: 'b', targetName: 'same', sourceRecords: [{ id: '1' }], project: r => [{ id: r.id, data: {} }] }
]});
assert.ok(collision.errors.some(e => e.code === 'TARGET_ID_COLLISION'));

const lostId = buildDryRun({ mappings: [{
  sourceName: 'legacy',
  targetName: 'target',
  sourceRecords: [{ id: 'original' }],
  project: () => [{ id: 'new-id', data: {} }]
}]});
assert.ok(lostId.errors.some(e => e.code === 'SOURCE_ID_NOT_PRESERVED'));

const duplicateSource = buildDryRun({ mappings: [{
  sourceName: 'legacy',
  targetName: 'target',
  sourceRecords: [{ id: 'duplicate' }, { id: 'duplicate' }],
  project: r => [{ id: r.id, data: {} }]
}]});
assert.equal(duplicateSource.safeToReview, false);
assert.ok(duplicateSource.errors.some(e => e.code === 'DUPLICATE_SOURCE_ID'));

const invalidTarget = buildDryRun({ mappings: [{
  sourceName: 'legacy',
  targetName: 'target',
  sourceRecords: [{ id: 'valid-source' }],
  project: r => [{ id: 'bad/target', data: {} }]
}]});
assert.equal(invalidTarget.safeToReview, false);
assert.ok(invalidTarget.errors.some(e => e.code === 'INVALID_TARGET_DOCUMENT'));

const projectionFailure = buildDryRun({ mappings: [{
  sourceName: 'legacy',
  targetName: 'target',
  sourceRecords: [{ id: 'source-1' }],
  project: () => { throw new Error('unsupported legacy shape'); }
}]});
assert.equal(projectionFailure.safeToReview, false);
assert.ok(projectionFailure.errors.some(e => e.code === 'PROJECTION_FAILED'));

console.log('migration-dry-run tests passed');
