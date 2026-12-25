'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function selectedDatabase(scope) {
  const opened = [];
  const sandbox = {
    indexedDB: {
      open(name) {
        opened.push(name);
        const request = {
          result: { objectStoreNames: { contains: () => true } },
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null
        };
        queueMicrotask(() => request.onsuccess && request.onsuccess());
        return request;
      }
    }
  };
  sandbox.window = sandbox;
  vm.runInNewContext(fs.readFileSync('js/employee-photo-isolation.js', 'utf8'), sandbox);
  if (scope) sandbox.__khEmployeeSessionScope = scope;
  vm.runInNewContext(fs.readFileSync('js/photo-store.js', 'utf8'), sandbox);
  await sandbox.KhushfaPhotoStore.db();
  return opened[0];
}

(async function(){
  const manager = await selectedDatabase({
    uid: 'manager-uid', storeId: 'manager-uid', role: 'manager'
  });
  assert.equal(manager, 'khushfa-measure',
    'the store owner retains access to existing local photos without moving them');

  const employee = await selectedDatabase({
    uid: 'staff-uid', storeId: 'manager-uid', role: 'employee'
  });
  assert.equal(employee,
    'khushfa-measure-v2-manager-uid-employee-staff-uid',
    'employee photos must use an identity-scoped database');

  const otherManager = await selectedDatabase({
    uid: 'other-uid', storeId: 'manager-uid', role: 'manager'
  });
  assert.notEqual(otherManager, 'khushfa-measure',
    'a non-owner manager identity cannot inherit the legacy photo database');

  await assert.rejects(selectedDatabase(null), /EMPLOYEE_PHOTO_SCOPE_REQUIRED/);
  console.log('employee photo store selection tests: PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
