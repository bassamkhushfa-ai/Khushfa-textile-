'use strict';
const assert = require('node:assert/strict');
const { buildDryRun } = require('../js/migration-dry-run');

const good = buildDryRun({ mappings: [{
  sourceName: 'legacy-sales',
  targetName: 'stores/storeA/sales',
  sourceRecords: [{ id: 'sale-1', total: 120 }, { id: 'sale-2', total: 75 }],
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

console.log('migration-dry-run tests passed');
