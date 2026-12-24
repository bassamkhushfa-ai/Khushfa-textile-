'use strict';

const { createHash } = require('node:crypto');

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function stableJson(value) {
  return JSON.stringify(canonical(value));
}

function digestIds(ids) {
  return createHash('sha256').update([...ids].sort().join('\n')).digest('hex');
}

/**
 * Compare two already-normalized, in-memory snapshots. This function is
 * intentionally read-only and has no Firebase, browser, or storage access.
 * Collection names and record IDs must be preserved by the projection.
 */
function reconcileSnapshots(source, target, collectionNames) {
  if (!source || !target || !Array.isArray(collectionNames) || !collectionNames.length) {
    throw new Error('RECONCILIATION_INPUT_REQUIRED');
  }

  const collections = [];
  const errors = [];
  const seenNames = new Set();

  for (const name of collectionNames) {
    if (typeof name !== 'string' || !name.trim() || seenNames.has(name)) {
      throw new Error('INVALID_OR_DUPLICATE_COLLECTION_NAME');
    }
    seenNames.add(name);
    const left = source[name];
    const right = target[name];
    if (!Array.isArray(left) || !Array.isArray(right)) {
      errors.push({ collection: name, code: 'COLLECTION_MISSING_OR_NOT_ARRAY' });
      collections.push({ collection: name, sourceCount: Array.isArray(left) ? left.length : null,
        targetCount: Array.isArray(right) ? right.length : null, missingIds: [], unexpectedIds: [],
        duplicateSourceIds: [], duplicateTargetIds: [], changedIds: [], sourceIdDigest: null, targetIdDigest: null });
      continue;
    }

    const index = (records, side) => {
      const map = new Map();
      const duplicates = [];
      const invalid = [];
      records.forEach((record, position) => {
        const id = record && record.id != null ? String(record.id) : '';
        if (!id.trim() || id.includes('/')) {
          invalid.push({ position, code: side.toUpperCase() + '_ID_MISSING_OR_INVALID' });
        } else if (map.has(id)) {
          duplicates.push(id);
        } else {
          map.set(id, record);
        }
      });
      return { map, duplicates: [...new Set(duplicates)].sort(), invalid };
    };

    const a = index(left, 'source');
    const b = index(right, 'target');
    const sourceIds = [...a.map.keys()].sort();
    const targetIds = [...b.map.keys()].sort();
    const missingIds = sourceIds.filter(id => !b.map.has(id));
    const unexpectedIds = targetIds.filter(id => !a.map.has(id));
    const changedIds = sourceIds.filter(id => b.map.has(id) && stableJson(a.map.get(id)) !== stableJson(b.map.get(id)));

    for (const item of a.invalid) errors.push({ collection: name, ...item });
    for (const item of b.invalid) errors.push({ collection: name, ...item });
    for (const id of a.duplicates) errors.push({ collection: name, id, code: 'DUPLICATE_SOURCE_ID' });
    for (const id of b.duplicates) errors.push({ collection: name, id, code: 'DUPLICATE_TARGET_ID' });
    for (const id of missingIds) errors.push({ collection: name, id, code: 'MISSING_TARGET_ID' });
    for (const id of unexpectedIds) errors.push({ collection: name, id, code: 'UNEXPECTED_TARGET_ID' });
    for (const id of changedIds) errors.push({ collection: name, id, code: 'RECORD_CONTENT_MISMATCH' });

    collections.push({
      collection: name,
      sourceCount: left.length,
      targetCount: right.length,
      missingIds,
      unexpectedIds,
      duplicateSourceIds: a.duplicates,
      duplicateTargetIds: b.duplicates,
      invalidSourceIds: a.invalid,
      invalidTargetIds: b.invalid,
      changedIds,
      sourceIdDigest: digestIds(sourceIds),
      targetIdDigest: digestIds(targetIds)
    });
  }

  return Object.freeze({
    mode: 'in-memory-read-only-reconciliation',
    writesPerformed: 0,
    passed: errors.length === 0,
    collectionCount: collections.length,
    collections,
    errors
  });
}

module.exports = { reconcileSnapshots };
