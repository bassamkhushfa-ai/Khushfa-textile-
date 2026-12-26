const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const loaderSource = fs.readFileSync('js/auth-first-script-loader.js', 'utf8');
const sandbox = {};
vm.runInNewContext(loaderSource, sandbox);
const manifest = Array.from(sandbox.KHRuntimeScriptLoader.manifest, path => path.split('?')[0]);
const externalScripts = Array.from(html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi), m => m[1]
  .split('?')[0]);

const businessScripts = [
  'js/photo-store.js',
  'js/measurement-utils.js',
  'js/customer-accounts.js',
  'js/inventory-core.js',
  'js/sales-core.js',
  'js/currency-settings.js',
  'js/stock-group-normalizer.js',
  'js/customer-accounts-ui.js',
  'js/measurement-app.js',
  'js/service-worker-register.js',
  'js/emoji-compat.js'
];
const expectedAuthFirstManifest = [
  'js/employee-local-isolation.js',
  'js/employee-photo-isolation.js',
  'js/employee-indexeddb-isolation.js',
  ...businessScripts
];

assert.deepEqual(manifest, expectedAuthFirstManifest,
  'auth-first manifest must match every production accounting script, in production order');
const position = path => externalScripts.indexOf(path);
assert.ok(position('js/auth-first-script-loader.js') >= 0,
  'auth-first script loader must be present in the page shell');
assert.ok(position('js/employee-browser.bundle.js') > position('js/auth-first-script-loader.js'),
  'employee browser modules must load after the inert auth-first loader');
for (const path of businessScripts) {
  assert.ok(!externalScripts.includes(path), `business script must not execute statically before auth: ${path}`);
  assert.ok(manifest.includes(path), `auth-first manifest is missing ${path}`);
}
assert.ok(!externalScripts.includes('js/firebase-sync.js'),
  'legacy UID-scoped Firebase sync must not execute in the auth-first app');
assert.ok(html.includes('id="employeeAuth"') && html.includes('id="khushfaApp" hidden'),
  'the auth gate must be visible while the accounting application remains hidden');
assert.ok(html.includes('createEmployeeAppBootstrap'),
  'the page must start the auth-first browser composition');
assert.ok(!manifest.includes('js/firebase-sync.js'),
  'the legacy UID-scoped sync module must never be loaded by the employee auth-first loader');
console.log('Production script-order contract tests passed');
