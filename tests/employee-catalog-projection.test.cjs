'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { projectEmployeeCatalog, projectEmployeeCatalogs } = require('../js/employee-catalog-projection');

test('projects only the current UI fields for all catalog collections', () => {
  const source = {
    cats: [{ id: 'cat-1', name: 'كتلوك', cust: 'زبون' }],
    whf: [{ id: 'folder-1', name: 'مستودع 1' }],
    whs: [{ id: 'fabric-1', fid: 'folder-1', name: 'قماش', num: '01', m: '20' }],
    invg: [{ id: 'group-1', name: 'بالمن' }],
    inv: [{ id: 'item-1', gid: 'group-1', name: 'بالمن 1', m: '15' }]
  };
  const result = projectEmployeeCatalogs(source);
  assert.deepEqual(result.cats[0], source.cats[0]);
  assert.deepEqual(result.whs[0], source.whs[0]);
  assert.deepEqual(result.invg[0], source.invg[0]);
  assert.deepEqual(result.inv[0], source.inv[0]);
});

test('rejects unknown, nested and finance-bearing catalog fields', () => {
  assert.throws(() => projectEmployeeCatalog([{ id: 'x', name: 'A', buy: 8 }], 'invg'),
    /EMPLOYEE_CATALOG_FIELD_NOT_ALLOWED/);
  assert.throws(() => projectEmployeeCatalog([{ id: 'x', name: { value: 'A' } }], 'invg'),
    /EMPLOYEE_CATALOG_FIELD_NOT_SCALAR/);
  assert.throws(() => projectEmployeeCatalog([{ id: 'x', fid: 'f', cost: 5 }], 'whs'),
    /EMPLOYEE_CATALOG_FIELD_NOT_ALLOWED/);
});

test('rejects invalid IDs, duplicates and missing parent references', () => {
  assert.throws(() => projectEmployeeCatalog([{ id: 'x', name: 'Group' }, { id: 'x', name: 'Group' }], 'invg'),
    /EMPLOYEE_CATALOG_ID_INVALID_OR_DUPLICATE/);
  assert.throws(() => projectEmployeeCatalog([{ id: 'x', gid: '' }], 'inv'),
    /EMPLOYEE_CATALOG_REQUIRED_FIELD_MISSING/);
  assert.throws(() => projectEmployeeCatalog([{ id: 'bad/id', name: 'A' }], 'invg'),
    /EMPLOYEE_CATALOG_ID_INVALID_OR_DUPLICATE/);
});

test('does not mutate source records', () => {
  const source = [{ id: 'g1', name: 'Group' }];
  const before = JSON.stringify(source);
  projectEmployeeCatalog(source, 'invg');
  assert.equal(JSON.stringify(source), before);
});
