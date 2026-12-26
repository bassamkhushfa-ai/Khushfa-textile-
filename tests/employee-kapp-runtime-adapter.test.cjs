'use strict';
const assert = require('node:assert/strict');
const { createEmployeeKappRuntimeAdapter, validateEmployeePayload, buildManagerKappRemotePatch } = require('../js/employee-kapp-runtime-adapter');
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
  let baseline = null, committedProjection = null;
  const employee = createEmployeeKappRuntimeAdapter({
    session:session('employee'), sync:employeeSync, kapp:employeeKapp,
    isSessionCurrent: () => current,
    employeeWriteRuntime: {
      setBaseline: value => { baseline = value; },
      commitProjection: async value => { committedProjection = value; return { committed:true, writeCount:1 }; }
    },
    buildEmployeeWriteProjection: value => ({ mode:'employee-store-document-projection', storeId:'store1', readOnly:true, writesPerformed:0, documents:[], source:value })
  });
  assert.deepEqual(await employee.refreshEmployeeSnapshot(), { applied:true, storeId:'store1', baselineDocuments:0 });
  assert.equal(applied, safe);
  assert.equal(baseline.source, safe);
  assert.deepEqual(await employee.commitEmployeeSnapshot(), { committed:true, writeCount:1 });
  assert.deepEqual(committedProjection.source, employeeKapp.snap());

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

  let managerApplied = null;
  let mergeInput = null;
  const duplicateMaterial = { id:'mat1', buy:4, rolls:[] };
  const managerBase = { sal:[{ id:'sale1', paid:35, lines:[{ p:8, c:3 }] }], stk:[duplicateMaterial, { ...duplicateMaterial }], mov:[] };
  const managerRuntime = createEmployeeKappRuntimeAdapter({
    session:session('manager'),
    sync:{
      mergeOperationalDocuments: async snapshot => {
        mergeInput = snapshot;
        return { ...snapshot, sal:[{ ...snapshot.sal[0], lines:[{ p:12, c:3 }] }] };
      }
    },
    kapp:{
      snap: () => managerBase,
      applyRemote: async value => { managerApplied = value; }
    },
    isSessionCurrent: () => current
  });
  assert.deepEqual(await managerRuntime.refreshManagerOperationalState(), { applied:true, storeId:'store1' });
  assert.equal(mergeInput, managerBase);
  assert.equal(Object.keys(managerApplied.sal).length, 1);
  assert.equal(managerApplied.sal.sale1.lines[0].p, 12);
  assert.equal(managerApplied.sal.sale1.lines[0].c, 3);
  assert.equal(managerApplied.sal.sale1.paid, 35);
  assert.equal(Object.keys(managerApplied.stk).length, 1);
  assert.equal(managerApplied.stk.mat1.buy, 4);
  assert.deepEqual(managerApplied.stk.mat1.rolls, []);
  assert.deepEqual(managerApplied.mov, {});
  assert.deepEqual(managerApplied.jobs, {});
  assert.throws(() => buildManagerKappRemotePatch({ sal:[], stk:[duplicateMaterial, { id:'mat1', buy:9, rolls:[] }], mov:[] }), /DUPLICATE_ID_CONFLICT/);
  await assert.rejects(employee.refreshManagerOperationalState(), /MANAGER_OPERATIONAL_READBACK_NOT_AVAILABLE/);

  let managerApplyCount = 0;
  current = true;
  const staleManager = createEmployeeKappRuntimeAdapter({
    session:session('manager'),
    sync:{ mergeOperationalDocuments: async snapshot => { current = false; return snapshot; } },
    kapp:{ snap: () => managerBase, applyRemote: async () => { managerApplyCount++; } },
    isSessionCurrent: () => current
  });
  await assert.rejects(staleManager.refreshManagerOperationalState(), /AUTH_SESSION_STALE/);
  assert.equal(managerApplyCount, 0);

  console.log('employee KAPP runtime adapter tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
