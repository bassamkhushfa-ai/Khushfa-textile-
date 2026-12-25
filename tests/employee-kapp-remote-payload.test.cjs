'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ARRAY_COLLECTIONS,
  REQUIRED_EMPLOYEE_COLLECTIONS,
  createEmployeeKappRemotePayload
} = require('../js/employee-kapp-remote-payload');

function fixture() {
  const collections = {
    jobs: { 'job-1': { id: 'job-1', name: 'Job' } },
    customerAccounts: [{ id: 'account-1', customerKey: 'customer-1', name: 'Customer', phone: '123' }]
  };
  for (const name of ARRAY_COLLECTIONS) collections[name] = [];
  collections.sal.push({ id: 'sale-1', no: '1', lines: [{ name: 'Fabric', q: 2, p: 10 }] });
  return collections;
}

test('builds the full KAPP.applyRemote keyed payload without exposing purchases', () => {
  const payload = createEmployeeKappRemotePayload(fixture());
  for (const name of ['jobs', ...ARRAY_COLLECTIONS, 'pur', 'open']) {
    assert.equal(typeof payload[name], 'object');
    assert.equal(Array.isArray(payload[name]), false);
  }
  assert.equal(payload.jobs['job-1'].name, 'Job');
  assert.equal(payload.sal['sale-1'].no, '1');
  assert.deepEqual(payload.sal['account-1'], {
    id: 'account-1', type: 'customerAccount',
    customerKey: 'customer-1', cust: 'Customer', phone: '123'
  });
  assert.deepEqual(payload.pur, {});
  assert.deepEqual(payload.open, {});
});

test('rejects missing operational collections instead of applying partial remote state', () => {
  const collections = fixture();
  delete collections.whf;
  assert.throws(() => createEmployeeKappRemotePayload(collections),
    /EMPLOYEE_KAPP_COLLECTION_MISSING:whf/);
});

test('rejects duplicate IDs and customer identity collisions', () => {
  const duplicate = fixture();
  duplicate.stk = [{ id: 'same' }, { id: 'same' }];
  assert.throws(() => createEmployeeKappRemotePayload(duplicate),
    /EMPLOYEE_KAPP_DUPLICATE_ID:stk:same/);

  const collision = fixture();
  collision.sal.push({ id: 'account-1', no: '2' });
  assert.throws(() => createEmployeeKappRemotePayload(collision),
    /EMPLOYEE_KAPP_CUSTOMER_ID_COLLISION:account-1/);
});

test('does not silently accept invalid job or customer records', () => {
  const badJob = fixture();
  badJob.jobs = { 'job-1': { id: 'different' } };
  assert.throws(() => createEmployeeKappRemotePayload(badJob),
    /EMPLOYEE_KAPP_JOB_INVALID:job-1/);

  const badCustomer = fixture();
  badCustomer.customerAccounts = [{ id: 'account-2', customerKey: 3, name: 'Customer' }];
  assert.throws(() => createEmployeeKappRemotePayload(badCustomer),
    /EMPLOYEE_KAPP_CUSTOMER_IDENTITY_INVALID:account-2/);
});
