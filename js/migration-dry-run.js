'use strict';

/* Read-only migration rehearsal. It never writes to Firebase or local storage.
   All projection logic must be supplied explicitly; unknown records fail closed. */

function stableClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function buildDryRun(spec) {
  if (!spec || !Array.isArray(spec.mappings) || !spec.mappings.length) {
    throw new Error('MIGRATION_MAPPINGS_REQUIRED');
  }
  const manifest = [];
  const errors = [];
  const seenTargets = new Set();

  for (const mapping of spec.mappings) {
    const { sourceName, targetName, sourceRecords, project } = mapping || {};
    if (!sourceName || !targetName || !Array.isArray(sourceRecords) || typeof project !== 'function') {
      throw new Error('INVALID_MIGRATION_MAPPING');
    }
    const sourceIds = new Set();
    let projectedCount = 0;
    const targetIds = [];
    for (let index = 0; index < sourceRecords.length; index++) {
      const source = sourceRecords[index];
      const id = source && source.id != null ? String(source.id) : '';
      if (!id.trim() || id.includes('/')) {
        errors.push({ sourceName, index, code: 'SOURCE_ID_MISSING_OR_INVALID' });
        continue;
      }
      if (sourceIds.has(id)) {
        errors.push({ sourceName, id, code: 'DUPLICATE_SOURCE_ID' });
        continue;
      }
      sourceIds.add(id);
      let outputs;
      try {
        outputs = project(stableClone(source), index);
      } catch (error) {
        errors.push({ sourceName, id, code: 'PROJECTION_FAILED', detail: String(error && error.message || error) });
        continue;
      }
      if (!Array.isArray(outputs) || outputs.length === 0) {
        errors.push({ sourceName, id, code: 'SOURCE_NOT_MAPPED' });
        continue;
      }
      let parentPreserved = false;
      for (const output of outputs) {
        const targetId = output && output.id != null ? String(output.id) : '';
        if (!targetId.trim() || targetId.includes('/') || !output.data || typeof output.data !== 'object') {
          errors.push({ sourceName, id, code: 'INVALID_TARGET_DOCUMENT' });
          continue;
        }
        const key = targetName + '/' + targetId;
        if (seenTargets.has(key)) {
          errors.push({ sourceName, id, targetId, code: 'TARGET_ID_COLLISION' });
          continue;
        }
        seenTargets.add(key);
        targetIds.push(targetId);
        projectedCount++;
        if (targetId === id) parentPreserved = true;
      }
      if (!parentPreserved) errors.push({ sourceName, id, code: 'SOURCE_ID_NOT_PRESERVED' });
    }
    manifest.push({
      source: sourceName,
      target: targetName,
      sourceCount: sourceRecords.length,
      uniqueValidSourceCount: sourceIds.size,
      projectedDocumentCount: projectedCount,
      targetIds
    });
  }

  return Object.freeze({
    mode: 'dry-run-only',
    writesPerformed: 0,
    safeToReview: errors.length === 0,
    manifest,
    errors
  });
}

module.exports = { buildDryRun };
