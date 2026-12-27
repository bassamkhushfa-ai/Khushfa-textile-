const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../../../roll-cut-preview');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'js/measurement-app.js'), 'utf8');
const originalApp = fs.readFileSync(path.join(__dirname, '../../../js/measurement-app.js'), 'utf8');

test('original app preview contains the real app shell and a test-only fake inventory', () => {
  assert.match(html, /id="khushfaApp"/);
  assert.match(html, /id="stkView"/);
  assert.match(html, /id="khStartTest"/);
  assert.match(html, /demo-material-balman-1/);
  assert.match(html, /demo-roll-1[\s\S]*?open:"7"[\s\S]*?warehouse:"1"/);
  assert.match(html, /demo-roll-2[\s\S]*?open:"10"[\s\S]*?warehouse:"2"/);
  assert.match(html, /بيانات وهمية فقط/);
  assert.match(html, /if\(!localStorage\.getItem\("khushfa-preview-seeded"\)\)/, "fake inventory should seed only once");
  assert.match(html, /if\(!localStorage\.getItem\("khushfa-sks-v1"\)\)put\("khushfa-sks-v1",\[\]\)/, "saved demo invoices must survive reloads");
  assert.match(html, /localStorage\.setItem\("khushfa-preview-seeded","1"\)/, "preview seed marker must be persisted");
});

test('preview loads only local app scripts and blocks network connections', () => {
  const sources = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map(match => match[1]);
  assert.deepEqual(sources, [
    'js/photo-store.js', 'js/measurement-utils.js', 'js/customer-accounts.js',
    'js/inventory-core.js', 'js/sales-core.js', 'js/currency-settings.js',
    'js/customer-accounts-ui.js', 'js/measurement-app.js'
  ]);
  assert.match(html, /connect-src ['"]?none/);
  assert.doesNotMatch(sources.join("\n"), /secure-startup|firebase/i);
  assert.doesNotMatch(html, /KHUSHFA_FIREBASE|firebaseio\.com/i);
  assert.doesNotMatch(html, /https:\/\//);
});

test('preview app copy stays identical to the current original invoice UI and retains roll allocation handling', () => {
  assert.equal(app, originalApp);
  assert.match(originalApp, /window\.KHUSHFA_STOCK_LEDGER_CUTOVER!==true/ , "canonical purchase ledger must remain gated until every stock write path is migrated");
  assert.match(originalApp, /function skPurchaseSaveLegacy\(\)/, "legacy purchase flow must remain available before cutover");
  assert.match(app, /function skAllocateStep\(button\)/);
  assert.match(app, /button\.closest\('\.fitem\[data-i\]'\)/);
  assert.match(app, /else if\(a==="allocstep"\)\{skAllocateStep\(b\);\}/);
  assert.match(app, /root\.addEventListener\("click"/);
});

test('manual inbound roll is not added locally until the atomic inbound movement succeeds', () => {
  const match = originalApp.match(/function skIn\(m\)\{([\s\S]*?)\n  \}\n  function skOut/);
  assert.ok(match, 'manual inbound handler should exist');
  const body = match[1];
  assert.match(body, /window\.__ksMovementAtomic\(\{materialId:m\.id,rollId:rid,record:movement,materialRecord:staged\}\)/);
  assert.ok(body.indexOf('window.__ksMovementAtomic(') < body.indexOf('m.rolls=staged.rolls'));
  assert.match(body, /catch\(function\(e\)\{alert\("لم يتم إنشاء الرول أو حفظ الوارد؛ بقي المخزون كما هو/);
  assert.match(body, /if\(typeof window\.__ksMovementAtomic!=="function"\)/);
});

// This regression suite is rerun after the original and preview app copies are synchronized.
test('manual stock out and adjustment fail closed when atomic movement saving is unavailable', () => {
  const match = originalApp.match(/function skAddMov\(mid,t,q,note,rid\)\{([\s\S]*?)\n  \}\n  function skIn/);
  assert.ok(match, 'stock movement handler should exist');
  const body = match[1];
  assert.match(body, /if\(t==="out"\|\|t==="adj"\)/);
  assert.match(body, /if\(typeof window\.__ksMovementAtomic!=="function"\)/);
  assert.ok(body.indexOf('return;') < body.indexOf('skMov.push(movement)'), 'missing atomic helper must return before any local write');
  assert.match(body, /window\.__ksMovementAtomic\(\{materialId:mid,rollId:rid,record:movement\}\)/);
});
