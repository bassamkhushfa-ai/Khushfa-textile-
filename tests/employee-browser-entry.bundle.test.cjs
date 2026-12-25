'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const bundlePath = process.argv[2];
assert.ok(bundlePath, 'bundle path argument required');
const source = fs.readFileSync(bundlePath, 'utf8');

const window = {};
const context = {
  window,
  console,
  Promise,
  Object,
  Array,
  Set,
  Map,
  Error,
  TypeError,
  String,
  Number,
  JSON
};
vm.runInNewContext(source, context, { timeout: 5000 });

const api = window.KHEmployeeBrowserModules;
assert.ok(api, 'browser entry must expose KHEmployeeBrowserModules');
for (const name of [
  'firebaseBridge',
  'firebaseSdkModuleLoader',
  'createEmployeeFirebaseAuthController',
  'createManagerInvitationAdapter',
  'createEmployeeStoreSync',
  'createEmployeeKappRuntimeAdapter',
  'createEmployeeKappStoreRuntime',
  'createEmployeeKappSaveHook',
  'createEmployeeAppBootstrap',
  'createEmployeeKappRemotePayload',
  'inspectKappSnapshot',
  'assertCompleteEmployeeRuntimeCoverage'
]) {
  assert.ok(api[name], 'missing browser export: ' + name);
}
assert.equal(typeof api.firebaseBridge.create, 'function');
assert.equal(typeof api.firebaseSdkModuleLoader.create, 'function');
assert.equal(typeof api.createEmployeeStoreSync, 'function');
assert.equal(typeof api.createEmployeeKappRuntimeAdapter, 'function');
assert.equal(typeof api.createEmployeeKappStoreRuntime, 'function');
assert.equal(typeof api.createEmployeeKappSaveHook, 'function');
assert.equal(typeof api.createEmployeeAppBootstrap, 'function');
assert.equal(typeof api.createEmployeeFirebaseAuthController, 'function');

// Loading the bundle must be inert: it must not initialize Firebase,
// authenticate a user, start sync, or touch the accounting runtime.
assert.equal(window.firebase, undefined);
assert.equal(window.KAPP, undefined);
console.log('Employee browser bundle smoke test passed');
