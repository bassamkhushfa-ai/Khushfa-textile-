'use strict';

/*
 * Narrow adapter between the role-aware store sync and the legacy KAPP bridge.
 * Production HTML is not connected yet; employee writes remain explicit calls.
 */
const REQUIRED_MAPS = Object.freeze([
  'jobs', 'fabs', 'cats', 'whs', 'whf', 'inv', 'invg', 'stk', 'stkg', 'mov', 'sal', 'pur'
]);

function validateEmployeePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('EMPLOYEE_KAPP_PAYLOAD_REQUIRED');
  }
  for (const key of REQUIRED_MAPS) {
    if (!Object.hasOwn(payload, key) || !payload[key] ||
        typeof payload[key] !== 'object' || Array.isArray(payload[key])) {
      throw new Error('EMPLOYEE_KAPP_PAYLOAD_MAP_INVALID:' + key);
    }
  }
  if (Object.keys(payload.pur).length !== 0 ||
      (payload.open && typeof payload.open === 'object' && Object.keys(payload.open).length !== 0)) {
    throw new Error('EMPLOYEE_PRIVATE_FINANCE_MUST_BE_EMPTY');
  }
  return true;
}

function createEmployeeKappRuntimeAdapter(options) {
  options = options || {};
  const { session, sync, kapp, isSessionCurrent, employeeWriteRuntime, buildEmployeeWriteProjection } = options;
  if (!session || !['manager', 'employee'].includes(session.role) ||
      session.emailVerified !== true || session.membershipActive !== true ||
      typeof session.uid !== 'string' || !session.uid) {
    throw new Error('KAPP_RUNTIME_SESSION_INVALID');
  }
  if (!sync || !kapp || typeof kapp.snap !== 'function' ||
      typeof kapp.applyRemote !== 'function' ||
      typeof isSessionCurrent !== 'function') {
    throw new TypeError('sync, KAPP bridge and session guard are required');
  }
  if (session.role === 'employee' &&
      (!employeeWriteRuntime || typeof employeeWriteRuntime.setBaseline !== 'function' ||
       typeof employeeWriteRuntime.commitProjection !== 'function' ||
       typeof buildEmployeeWriteProjection !== 'function')) {
    throw new TypeError('employee write runtime and projection adapter are required');
  }
  function assertCurrent() {
    if (!isSessionCurrent(session)) {
      const error = new Error('AUTH_SESSION_STALE');
      error.code = 'AUTH_SESSION_STALE';
      throw error;
    }
  }
  return Object.freeze({
    publishManagerSnapshot: async function() {
      if (session.role !== 'manager' || typeof sync.publishSnapshot !== 'function') {
        throw new Error('MANAGER_PUBLISH_NOT_AVAILABLE');
      }
      assertCurrent();
      const snapshot = kapp.snap();
      assertCurrent();
      return sync.publishSnapshot(snapshot);
    },
    refreshManagerOperationalState: async function() {
      if (session.role !== 'manager' || typeof sync.mergeOperationalDocuments !== 'function') {
        throw new Error('MANAGER_OPERATIONAL_READBACK_NOT_AVAILABLE');
      }
      assertCurrent();
      const base = kapp.snap();
      assertCurrent();
      const merged = await sync.mergeOperationalDocuments(base);
      assertCurrent();
      if (!merged || typeof merged !== 'object' || Array.isArray(merged)) {
        throw new Error('MANAGER_OPERATIONAL_MERGE_INVALID');
      }
      await kapp.applyRemote(merged);
      assertCurrent();
      return Object.freeze({ applied: true, storeId: session.storeId });
    },
    refreshEmployeeSnapshot: async function() {
      if (session.role !== 'employee' || typeof sync.loadEmployeeSnapshot !== 'function') {
        throw new Error('EMPLOYEE_READ_NOT_AVAILABLE');
      }
      assertCurrent();
      const snapshot = await sync.loadEmployeeSnapshot();
      assertCurrent();
      if (!snapshot || snapshot.mode !== 'employee-store-snapshot' ||
          snapshot.storeId !== session.storeId) {
        throw new Error('EMPLOYEE_STORE_SNAPSHOT_INVALID');
      }
      validateEmployeePayload(snapshot.kappPayload);
      const baseline = buildEmployeeWriteProjection(snapshot.kappPayload, session.storeId);
      employeeWriteRuntime.setBaseline(baseline);
      assertCurrent();
      await kapp.applyRemote(snapshot.kappPayload);
      assertCurrent();
      return Object.freeze({ applied: true, storeId: session.storeId,
        baselineDocuments: baseline.documents.length });
    },
    commitEmployeeSnapshot: async function() {
      if (session.role !== 'employee') throw new Error('EMPLOYEE_WRITE_ROLE_REQUIRED');
      assertCurrent();
      const current = kapp.snap();
      assertCurrent();
      const projection = buildEmployeeWriteProjection(current, session.storeId);
      const result = await employeeWriteRuntime.commitProjection(projection);
      assertCurrent();
      return result;
    }
  });
}

module.exports = { REQUIRED_MAPS, validateEmployeePayload, createEmployeeKappRuntimeAdapter };
