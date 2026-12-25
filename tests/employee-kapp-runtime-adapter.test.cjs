'use strict';
const assert = require('node:assert/strict');
const { createEmployeeKappRuntimeAdapter, validateEmployeePayload } = require('../js/employee-kapp-runtime-adapter');
const maps = ['jobs','fabs','cats','whs','whf','inv','invg','stk','stkg','mov','sal','pur'];
function payload() { const out = {}; for (const key of maps) out[key] = {}; out.open = {}; return out; }
function session(role) { return { uid:'u1', storeId:'store1', role, emailVerified:true, membershipActive:true }; }
(async function(){
  const safe = payload();
  assert.equal(validateEmployeePayload(safe), true);
  const leaked = payload(); leaked.pur.secret = { cost: 99 };
  assert.throws(() => validateEmployeePayload(leaked), /PRIVATE_FINANCE/);

  let applied = null, current = true, published = null;
  const employeeSync = { loadEmployeeSnapshot: async () => ({ mode:'employee-store-snapshot', storeId:'store1', kappPayload:safe }) };
  const employeeKapp = { snap: () => ({}), applyRemote: value => { applied = value; } };
  const employee = createEmployeeKappRuntimeAdapter({
    session:session('employee'), sync:employeeSync, kapp:employeeKapp,
    isSessionCurrent: () => current
  });
  assert.deepEqual(await employee.refreshEmployeeSnapshot(), { applied:true, storeId:'store1' });
  assert.equal(applied, safe);

  applied = null; current = false;
  await assert.rejects(employee.refreshEmployeeSnapshot(), /AUTH_SESSION_STALE/);
  assert.equal(applied, null);

  current = true;
  const manager = createEmployeeKappRuntimeAdapter({
    session:session('manager'),
    sync:{ publishSnapshot: async snap => { published = snap; return { published:true }; } },
    kapp:{ snap: () => ({ jobs:{j1:{id:'j1'}} }), applyRemote: () => assert.fail('manager must not apply employee payload') },
    isSessionCurrent: () => current
  });
  assert.deepEqual(await manager.publishManagerSnapshot(), { published:true });
  assert.deepEqual(published, { jobs:{j1:{id:'j1'}} });
  await assert.rejects(employee.publishManagerSnapshot(), /MANAGER_PUBLISH_NOT_AVAILABLE/);
  console.log('employee KAPP runtime adapter tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
