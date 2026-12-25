const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const loaderSource = fs.readFileSync('js/auth-first-script-loader.js', 'utf8');
const sandbox = {};
vm.runInNewContext(loaderSource, sandbox);
const manifest = Array.from(sandbox.KHRuntimeScriptLoader.manifest);
const externalScripts = Array.from(html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi), m => m[1]
  .split('?')[0]);

const businessScripts = [
  'js/photo-store.js',
  'js/measurement-utils.js',
  'js/customer-accounts.js',
  'js/inventory-core.js',
  'js/sales-core.js',
  'js/currency-settings.js',
  'js/customer-accounts-ui.js',
  'js/measurement-app.js'
];
const expectedAuthFirstManifest = [
  'js/employee-local-isolation.js',
  'js/employee-photo-isolation.js',
  'js/employee-indexeddb-isolation.js',
  ...businessScripts
];

assert.deepEqual(manifest, expectedAuthFirstManifest,
  'auth-first manifest must match every production accounting script, in production order');
for (const path of businessScripts) {
  assert.ok(externalScripts.includes(path), `production index.html is missing ${path}`);
}
const position = path => externalScripts.indexOf(path);
for (let i = 1; i < businessScripts.length; i++) {
  assert.ok(position(businessScripts[i - 1]) < position(businessScripts[i]),
    `production script order changed: ${businessScripts[i - 1]} must precede ${businessScripts[i]}`);
}
assert.ok(position('js/measurement-app.js') < position('js/firebase-sync.js'),
  'legacy firebase-sync currently starts only after accounting scripts; auth-first integration must replace this ordering');
assert.ok(!manifest.includes('js/firebase-sync.js'),
  'the legacy UID-scoped sync module must never be loaded by the employee auth-first loader');
assert.ok(position('js/firebase-sync.js') >= 0,
  'the legacy sync script is expected in the current production shell until a separately approved migration');
console.log('Production script-order contract tests passed');
