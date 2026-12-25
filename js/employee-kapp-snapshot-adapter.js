'use strict';

/* Rebuilds the legacy KAPP keyed collections from validated employee views.
   All nested records are reconstructed from the approved read-only projections. */
const { createEmployeeKappRemotePayload } = require('./employee-kapp-remote-payload');

function rowsByParent(groups, label) {
  if (!Array.isArray(groups)) throw new Error('EMPLOYEE_NESTED_GROUPS_REQUIRED:' + label);
  const out = new Map();
  for (const group of groups) {
    if (!group || typeof group.parentId !== 'string' || !Array.isArray(group.rows) ||
        out.has(group.parentId)) throw new Error('EMPLOYEE_NESTED_GROUP_INVALID:' + label);
    const orderedRows = group.rows.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    out.set(group.parentId, orderedRows.map(row => {
      if (!row || typeof row.id !== 'string' || !row.data || typeof row.data !== 'object') {
        throw new Error('EMPLOYEE_NESTED_ROW_INVALID:' + label);
      }
      return { ...row.data, id: row.data.id == null ? row.id : row.data.id };
    }));
  }
  return out;
}

function records(rows, label) {
  if (!Array.isArray(rows)) throw new Error('EMPLOYEE_ROWS_REQUIRED:' + label);
  return rows.map(row => {
    if (!row || typeof row.id !== 'string' || !row.data || typeof row.data !== 'object') {
      throw new Error('EMPLOYEE_ROW_INVALID:' + label);
    }
    return { ...row.data, id: row.data.id == null ? row.id : row.data.id };
  });
}

function createEmployeeKappSnapshot(collections) {
  if (!collections || typeof collections !== 'object') {
    throw new Error('EMPLOYEE_COLLECTIONS_REQUIRED');
  }
  const lines = rowsByParent(collections.lines, 'lines');
  const priceEdits = rowsByParent(collections.priceEdits, 'priceEdits');
  const rolls = rowsByParent(collections.rolls, 'rolls');
  const fabItems = rowsByParent(collections.fabItems, 'fabItems');

  const sales = records(collections.sales, 'sales').map(sale => ({
    ...sale,
    lines: lines.get(sale.id) || [],
    priceEdits: priceEdits.get(sale.id) || []
  }));
  const inventory = records(collections.inventory, 'inventory').map(material => ({
    ...material,
    rolls: rolls.get(material.id) || []
  }));
  const fabs = records(collections.fabs, 'fabs').map(fab => ({
    ...fab,
    items: fabItems.get(fab.id) || []
  }));

  const jobs = {};
  if (Array.isArray(collections.jobs)) {
    for (const row of collections.jobs) {
      if (!row || typeof row.id !== 'string' || !row.data ||
          typeof row.data !== 'object' || String(row.data.id) !== row.id || jobs[row.id]) {
        throw new Error('EMPLOYEE_JOB_ROW_INVALID');
      }
      jobs[row.id] = row.data;
    }
  } else if (collections.jobs && typeof collections.jobs === 'object') {
    for (const [id, record] of Object.entries(collections.jobs)) {
      if (!record || typeof record !== 'object' || String(record.id) !== id || jobs[id]) {
        throw new Error('EMPLOYEE_JOB_ROW_INVALID');
      }
      jobs[id] = record;
    }
  } else {
    throw new Error('EMPLOYEE_ROWS_REQUIRED:jobs');
  }

  return createEmployeeKappRemotePayload({
    jobs,
    fabs,
    cats: records(collections.cats, 'cats'),
    whs: records(collections.whs, 'whs'),
    whf: records(collections.whf, 'whf'),
    inv: records(collections.inv, 'inv'),
    invg: records(collections.invg, 'invg'),
    stk: inventory,
    stkg: records(collections.stkg, 'stkg'),
    mov: records(collections.movements, 'movements'),
    sal: sales,
    customerAccounts: records(collections.customerAccounts, 'customerAccounts')
  });
}

module.exports = { createEmployeeKappSnapshot };
