'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { projectEmployeeJob, projectEmployeeJobs } = require('../js/employee-job-projection');

function fixture() {
  return {
    id: 'job-1', kind: 'curtain', saved: true, updated: 123,
    head: {
      name: 'Customer', phone: '099000', addr: 'Street', date: '2026-12-25',
      install: '2026-12-30', deposit: 100, deposit2: 50, disc: 20, rate: 150
    },
    rooms: [{
      name: 'Living room',
      price: { fab: 500, rod: 80 },
      wins: [{
        w: '200', h: '250', type: 'شيفون', lining: true, model: 'زم عادي',
        photos: ['private-photo-data'], note: 'Window note', fabric: '3.5',
        buy: 9, cost: 50
      }]
    }]
  };
}

test('projects nested jobs with operational fields only', () => {
  const result = projectEmployeeJob(fixture());
  assert.equal(result.id, 'job-1');
  assert.equal(result.head.name, 'Customer');
  assert.equal(result.head.phone, '099000');
  assert.equal(result.rooms[0].name, 'Living room');
  assert.equal(result.rooms[0].wins[0].w, '200');
  assert.equal(result.rooms[0].wins[0].note, 'Window note');
  assert.equal(Object.hasOwn(result.head, 'deposit'), false);
  assert.equal(Object.hasOwn(result.head, 'disc'), false);
  assert.equal(Object.hasOwn(result.head, 'rate'), false);
  assert.equal(Object.hasOwn(result.rooms[0], 'price'), false);
  assert.equal(Object.hasOwn(result.rooms[0].wins[0], 'photos'), false);
  assert.equal(Object.hasOwn(result.rooms[0].wins[0], 'buy'), false);
  assert.equal(Object.hasOwn(result.rooms[0].wins[0], 'cost'), false);
});

test('rejects invalid nested shapes and non-scalar operational values', () => {
  const invalid = fixture();
  invalid.rooms[0].wins[0].w = { value: 200 };
  assert.throws(() => projectEmployeeJob(invalid), /EMPLOYEE_JOB_INVALID_FIELD/);
  const missingRooms = fixture();
  delete missingRooms.rooms;
  assert.throws(() => projectEmployeeJob(missingRooms), /EMPLOYEE_JOB_SHAPE_INVALID/);
});

test('projects KAPP jobs keyed by ID and rejects key mismatches', () => {
  const jobs = projectEmployeeJobs({ 'job-1': fixture() });
  assert.equal(jobs['job-1'].id, 'job-1');
  const bad = fixture();
  bad.id = 'different';
  assert.throws(() => projectEmployeeJobs({ 'job-1': bad }), /EMPLOYEE_JOB_KEY_ID_MISMATCH/);
});

test('does not mutate source jobs', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  projectEmployeeJob(input);
  assert.equal(JSON.stringify(input), before);
});
