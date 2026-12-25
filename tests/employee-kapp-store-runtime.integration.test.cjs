'use strict';
const assert = require('node:assert/strict');
const { createEmployeeKappStoreRuntime } = require('../js/employee-kapp-store-runtime');

function memoryFirestore(seed) {
  const docs = new Map(Object.entries(seed || {}));
  const path = parts => parts.join('/');
  const sdk = {
    doc(_db, ...parts) { return { path:path(parts) }; },
    collection(_db, ...parts) { return { path:path(parts) }; },
    async getDoc(ref) {
      const value = docs.get(ref.path);
      return { exists:() => value !== undefined, data:() => value };
    },
    async getDocs(ref) {
      const prefix = ref.path + '/';
      const rows = [];
      for (const [key, data] of docs) {
        if (!key.startsWith(prefix)) continue;
        const tail = key.slice(prefix.length);
        if (!tail || tail.includes('/')) continue;
        rows.push({ id:tail, data:() => data });
      }
      return { forEach(fn) { rows.forEach(fn); } };
    },
    writeBatch() {
      const writes = [];
      return {
        set(ref, data) { writes.push([ref.path, data]); },
        async commit() { writes.forEach(([key, data]) => docs.set(key, data)); }
      };
    }
  };
  return { db:{}, sdk, docs };
}
const manager = { uid:'manager-1', email:'m@example.com', storeId:'manager-1', role:'manager', emailVerified:true, membershipActive:true };
const employee = { uid:'employee-1', email:'e@example.com', storeId:'manager-1', role:'employee', emailVerified:true, membershipActive:true };
const managerAuth = { currentUser:{ uid:manager.uid, email:manager.email, emailVerified:true } };
const employeeAuth = { currentUser:{ uid:employee.uid, email:employee.email, emailVerified:true } };
const safeSource = { employee:{ collections:{
  jobs:{}, fabs:[], cats:[], whf:[], whs:[], invg:[], inv:[], stkg:[],
  stk:[], mov:[], customerAccounts:[],
  sal:[{ id:'sale-1', no:'1', ts:1000, lines:[{ name:'قماش', q:2, p:15 }], priceEdits:[] }]
} } };
(async function(){
  const store = memoryFirestore({
    'stores/manager-1/members/manager-1':{ uid:manager.uid, email:manager.email, role:'manager', active:true },
    'stores/manager-1/members/employee-1':{ uid:employee.uid, email:employee.email, role:'employee', active:true }
  });
  let currentManager = true, currentEmployee = true, applied = null;
  const managerRuntime = createEmployeeKappStoreRuntime({
    session:manager, db:store.db, auth:managerAuth, sdk:store.sdk,
    kapp:{ snap:() => ({ legacy:true }), applyRemote:() => assert.fail('manager must not apply employee view') },
    isSessionCurrent:() => currentManager,
    adaptSnapshot:() => safeSource
  });
  await managerRuntime.publishManagerSnapshot();
  const employeeKapp = { snap:() => applied, applyRemote:value => { applied = value; } };
  const employeeRuntime = createEmployeeKappStoreRuntime({
    session:employee, db:store.db, auth:employeeAuth, sdk:store.sdk,
    kapp:employeeKapp,
    isSessionCurrent:() => currentEmployee
  });
  const result = await employeeRuntime.refreshEmployeeSnapshot();
  assert.deepEqual(result, { applied:true, storeId:'manager-1', baselineDocuments:2 });
  assert.ok(applied && applied.sal && applied.pur);
  assert.equal(Object.keys(applied.pur).length, 0);
  assert.equal(Object.keys(applied.sal).length, 1);
  applied.sal['sale-1'].lines[0].p = 18;
  applied.sal['sale-1'].priceEdits.push({ lineIndex:0, oldPrice:15, newPrice:18, at:2000 });
  const saved = await employeeRuntime.commitEmployeeSnapshot();
  assert.equal(saved.committed, true);
  assert.equal(saved.deltaCount, 2);
  assert.equal(store.docs.get('stores/manager-1/sales/sale-1/lines/line-000000').p, 18);
  assert.equal(store.docs.get('stores/manager-1/sales/sale-1/priceEdits/edit-000000').newPrice, 18);
  currentEmployee = false;
  await assert.rejects(employeeRuntime.refreshEmployeeSnapshot(), /AUTH_SESSION_STALE/);
  currentManager = false;
  await assert.rejects(managerRuntime.publishManagerSnapshot(), /AUTH_SESSION_STALE/);
  console.log('employee KAPP store runtime integration tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
