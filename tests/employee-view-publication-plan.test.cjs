'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeViewPublicationPlan, mapEmployeeViewPath } =
  require('../js/employee-view-publication-plan');

function fixture() {
  return { employee: { collections: {
    fabs: [], cats: [], whf: [], whs: [], invg: [], inv: [], stkg: [{ id: 'sg-1', name: 'بالمن' }],
    jobs: { 'job-1': { id: 'job-1', kind: 'curtain', saved: true, updated: 1, head: { name: 'Customer', deposit: 50 }, rooms: [{ name: 'Living', price: 99, wins: [{ w: 200, h: 250, buy: 8, photos: ['x'] }] }] } },
    sal: [{
      id: 's-1', no: 'S-1', ts: 1, paid: 12,
      lines: [{ name: 'Fabric', q: 2, p: 6 }],
      priceEdits: [{ lineIndex: 0, oldPrice: 5, newPrice: 6, at: 2 }]
    }],
    stk: [{ id: 'm-1', name: 'Material', open: 20,
      rolls: [{ id: 'r-1', name: 'Roll', open: 20 }] }],
    mov: [{ id: 'mv-1', mid: 'm-1', t: 'out', q: 2 }],
    customerAccounts: [{ id: 'c-1', customerKey: 'key-1', name: 'Customer' }]
  }}};
}

test('maps approved source docs into isolated employee view tree', () => {
  const plan = createEmployeeViewPublicationPlan(fixture(), 'manager-uid');
  const paths = plan.publications.map(x => x.path);
  assert.equal(plan.mode, 'employee-view-publication-plan');
  assert.equal(plan.executed, false);
  assert.equal(plan.writeCount, 9);
  for (const path of [
    'stores/manager-uid/employeeViews/jobs/items/job-1',
    'stores/manager-uid/employeeViews/sales/items/s-1',
    'stores/manager-uid/employeeViews/sales/items/s-1/lines/line-000000',
    'stores/manager-uid/employeeViews/sales/items/s-1/priceEdits/edit-000000',
    'stores/manager-uid/employeeViews/stkg/items/sg-1',
    'stores/manager-uid/employeeViews/inventory/items/m-1',
    'stores/manager-uid/employeeViews/inventory/items/m-1/rolls/r-1',
    'stores/manager-uid/employeeViews/movements/items/mv-1',
    'stores/manager-uid/employeeViews/customerAccounts/items/c-1'
  ]) assert.ok(paths.includes(path), path);
  assert.equal(plan.publications.find(x => x.path.includes('/priceEdits/')).operation, 'create');
  const job = plan.publications.find(x => x.path.endsWith('/jobs/items/job-1'));
  assert.equal(job.data.id, 'job-1');
  assert.equal(JSON.parse(job.data.payload).head.deposit, undefined);
  assert.equal(JSON.parse(job.data.payload).rooms[0].wins[0].buy, undefined);
  assert.equal(plan.publications.find(x => x.path.endsWith('/items/s-1')).operation, 'set');
});

test('rejects unknown paths, financial fields and nested values', () => {
  assert.throws(() => mapEmployeeViewPath('stores/x/purchases/p-1'),
    /EMPLOYEE_VIEW_SOURCE_PATH_NOT_APPROVED/);
  const unsafe = fixture();
  unsafe.employee.collections.sal[0].lines[0].c = 4;
  assert.throws(() => createEmployeeViewPublicationPlan(unsafe, 'manager-uid'),
    /SALE_LINE:UNKNOWN_FIELD:c/);
  const nested = fixture();
  nested.employee.collections.stk[0].name = { private: 'data' };
  assert.throws(() => createEmployeeViewPublicationPlan(nested, 'manager-uid'),
    /INVENTORY_MATERIAL:NON_SCALAR_FIELD:name/);
});

test('never mutates source snapshot and returns a non-executing plan', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const plan = createEmployeeViewPublicationPlan(input, 'manager-uid');
  assert.equal(JSON.stringify(input), before);
  assert.equal(plan.executed, false);
  assert.equal(plan.publications.every(x => x.path.includes('/employeeViews/')), true);
});

test('rejects invalid store IDs and duplicate projected paths', () => {
  assert.throws(() => createEmployeeViewPublicationPlan(fixture(), 'bad/store'),
    /STORE_ID_REQUIRED/);
  const duplicate = fixture();
  duplicate.employee.collections.mov.push({ ...duplicate.employee.collections.mov[0] });
  assert.throws(() => createEmployeeViewPublicationPlan(duplicate, 'manager-uid'),
    /DUPLICATE_EMPLOYEE_DOCUMENT_PATH/);
});
