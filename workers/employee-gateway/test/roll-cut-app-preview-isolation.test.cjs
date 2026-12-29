const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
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
  assert.match(html, /if\(!localStorage\.getItem\("khushfa-preview-seeded-v2"\)\)/, "demo inventory should be refreshed once for the current preview version");
  assert.match(html, /"khushfa-sks-v1"[\s\S]*?forEach\(function\(k\)\{if\(!localStorage\.getItem\(k\)\)put\(k,\[\]\);\}\)/, "saved demo invoices must survive reloads");
  assert.match(html, /localStorage\.setItem\("khushfa-preview-seeded-v2","1"\)/, "preview v2 seed marker must be persisted");
});

test('preview loads only local app scripts and blocks network connections', () => {
  const sources = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map(match => match[1]);
  assert.deepEqual(sources, [
    'js/photo-store.js', '../js/measurement-utils.js', 'js/customer-accounts.js',
    'js/inventory-core.js', 'js/sales-core.js', 'js/currency-settings.js',
    'js/customer-accounts-ui.js', 'js/measurement-app.js'
  ]);
  assert.match(html, /connect-src ['"]?none/);
  assert.doesNotMatch(sources.join("\n"), /secure-startup|firebase/i);
  assert.doesNotMatch(html, /KHUSHFA_FIREBASE|firebaseio\.com/i);
  assert.doesNotMatch(html, /https:\/\//);
});

test('preview test launcher opens the material picker and reseeds demo inventory for stale preview sessions', () => {
  assert.match(html, /khushfa-preview-seeded-v2/);
  assert.match(html, /put\("khushfa-skm-v1",\[\{id:"demo-material-balman-1"/);
  assert.match(html, /var picker=document\.querySelector\("\.skov #skPr"\)/);
  assert.match(html, /picker\.querySelector\('\[data-mid="demo-material-balman-1"\]'\)/);
  assert.doesNotMatch(html, /click\('\.skov \[data-mid="demo-material-balman-1"\]'\)/);
  assert.match(html, /لم تفتح نافذة اختيار المادة/);
});

test('isolated preview uses a local-only sale bridge and never connects to Firebase', () => {
  assert.match(html, /id="khushfa-preview-sale-bridge"/);
  assert.match(html, /window\.__ksSaleAtomic=function\(request\)/);
  assert.match(html, /previewOnly:true/);
  assert.match(html, /khushfa-preview-sale-operations/);
  assert.doesNotMatch(html, /firebase-sync|firebaseio\.com|KHUSHFA_FIREBASE/i);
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


test('new material creation waits for atomic cloud save and records opening stock as one inbound movement', () => {
  const match = originalApp.match(/function skMatSave\(\)\{([\s\S]*?)\n  \}\n  function skBlankPurchaseLine/);
  assert.ok(match, 'material save handler should exist');
  const body = match[1];
  assert.match(body, /window\.__ksMovementAtomic\(\{materialId:o\.id,rollId:rid,record:movement,materialRecord:o\}\)/);
  assert.match(body, /window\.__ksStockMetadataAtomic\(o\)/);
  assert.match(body, /open:"0"/, 'opening quantity must not be duplicated in the legacy roll opening field');
  assert.ok(body.indexOf('window.__ksMovementAtomic(') < body.indexOf('skMat.push(o)'), 'material must not appear locally before the cloud transaction succeeds');
  assert.match(body, /لم تتم إضافة المادة؛ لم يتغير المخزون/);
});

test('existing material edits wait for owner-only atomic stock metadata sync', () => {
  const match = originalApp.match(/function skMatSave\(\)\{([\s\S]*?)\n  \}\n  function skBlankPurchaseLine/);
  assert.ok(match, 'material save handler should exist');
  const body = match[1];
  assert.match(body, /if\(m\)\{/);
  assert.match(body, /window\.__ksStockMetadataAtomic\(staged\)/);
  assert.ok(body.indexOf('window.__ksStockMetadataAtomic(') < body.indexOf('for(var k in o)m[k]=o[k]'), 'local material values must wait for atomic cloud confirmation');
  assert.match(body, /لم يتم حفظ تعديل المادة؛ بقيت البيانات كما هي/);
});

test('whole-roll warehouse transfer waits for the atomic ledger transfer and preserves the roll identity', () => {
  const match = originalApp.match(/else if\(a==="rollwh"&&cur\)\{([\s\S]*?)\n    else if\(a==="in"/);
  assert.ok(match, 'roll warehouse action should exist');
  const body = match[1];
  assert.match(body, /window\.__ksWarehouseTransferAtomic\(staged,rid,oldWh,nw,ledNewId\(\)\)/);
  assert.match(body, /var oldWh=String\(rr\.warehouse\|\|staged\.warehouse\|\|"1"\)/);
  assert.match(body, /if\(nw===oldWh\)/);
  assert.ok(body.indexOf('window.__ksWarehouseTransferAtomic(') < body.indexOf('cur.rolls=staged.rolls'), 'local warehouse assignment must wait for the atomic ledger transfer');
  assert.match(body, /لم يتم نقل الرول؛ بقي المستودع والكمية كما هما/);
  assert.match(body, /مع الحفاظ على رقم الرول والكمية وسجل الحركات/);
});

test('original sales UI and Firebase sync scripts pass JavaScript syntax validation', () => {
  execFileSync(process.execPath, ['--check', path.join(__dirname, '../../../js/measurement-app.js')]);
  execFileSync(process.execPath, ['--check', path.join(__dirname, '../../../js/firebase-sync.js')]);
});

test('sales are saved only after the owner-only atomic cloud bridge succeeds', () => {
  const match = originalApp.match(/function skSaleSave\(\)\{([\s\S]*?)\n  \}\n  function skSaleVoid/);
  assert.ok(match, 'sale save handler should exist');
  const body = match[1];
  assert.match(body, /window\.__ksSaleAtomic\(\{action:action,invoice:rec\}\)/);
  assert.match(body, /if\(ex\)\{rec\.id=String\(ex\.id\);rec\.no=ex\.no;rec\.ts=ex\.ts;\}/, 'price edits must retain the saved invoice id required by the atomic bridge');
  assert.ok(body.indexOf('window.__ksSaleAtomic(') < body.indexOf('skSal.push(rec)'), 'new invoice must not be added locally before cloud success');
  assert.match(body, /catch\(function\(error\)\{[\s\S]*لم يتم اعتماد الفاتورة/);
  assert.match(body, /if\(typeof window\.__ksSaleAtomic!=="function"\)/);
});

test('sale void and restore update local invoice state only after the atomic cloud operation', () => {
  const match = originalApp.match(/function skSaleVoid\(\)\{([\s\S]*?)\n  \}\n  function skSaleSlip/);
  assert.ok(match, 'sale state handler should exist');
  const body = match[1];
  assert.match(body, /window\.__ksSaleAtomic\(\{action:"state",invoice:next\}\)/);
  assert.ok(body.indexOf('window.__ksSaleAtomic(') < body.indexOf('ex.void=next.void'), 'invoice state must not change before cloud success');
  assert.match(body, /لم يتم تغيير حالة الفاتورة أو المخزون/);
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

test('Firebase sync exposes an owner-only atomic stock metadata bridge with version tracking', () => {
  const sync = fs.readFileSync(path.join(__dirname, '../../../js/firebase-sync.js'), 'utf8');
  assert.match(sync, /window\.__ksStockMetadataAtomic=function\(record\)/);
  assert.match(sync, /adapter\.syncLegacyStock\(\{id:id,record:record,expectedU:base&&typeof base\.u==="number"\?base\.u:null\}\)/);
  assert.match(sync, /meta\.stk\[id\]=\{h:recordHash\("stk",record\),u:result\.legacyStamp\}/);
  assert.match(sync, /atomicPurchasePending\|\|atomicMovementPending\|\|atomicSalePending/);
  assert.match(sync, /!syncReady\|\|\(atomicPurchasePending\|\|atomicMovementPending\|\|atomicSalePending\)\)return Promise\.resolve\(\)/);
});

test('Firebase sync exposes the owner-only atomic sale bridge used by the sales UI', () => {
  const sync = fs.readFileSync(path.join(__dirname, '../../../js/firebase-sync.js'), 'utf8');
  assert.match(sync, /atomicSalePending=false,atomicSaleModule=null/);
  assert.match(sync, /window\.__ksSaleAtomic=function\(request\)/);
  assert.match(sync, /adapter\.postSale\(\{saleId:id,lines:stockLines,legacyWrite:legacyWrite\}\)/);
  assert.match(sync, /adapter\.changeSaleState\(\{saleId:id,changeId:changeId,action:invoice\.void\?"void":"restore",legacyWrite:legacyWrite\}\)/);
  assert.match(sync, /adapter\.syncLegacySale\(\{saleId:id,legacyWrite:legacyWrite\}\)/);
  assert.match(sync, /meta\.sal\[id\]=\{h:recordHash\("sal",invoice\),u:result\.legacyStamp\}/);
  assert.match(sync, /atomicPurchasePending\|\|atomicMovementPending\|\|atomicSalePending/);
});



test('roll archive waits for the atomic zero-balance archive and preserves invoice and movement history', () => {
  const start = originalApp.indexOf('function skRollDel(m,rid){');
  const end = originalApp.indexOf('  function skMatDel', start);
  assert.ok(start >= 0 && end > start, 'roll archive handler should exist');
  const body = originalApp.slice(start, end);
  assert.ok(body.includes('Math.abs(fnum(balance))>0.0001'), 'nonzero roll balances must block archive');
  assert.ok(body.includes('saleHistory=skSal.filter'), 'historical sale references must be retained and checked');
  assert.ok(body.includes('window.__ksArchiveRollAtomic(staged,rid)'), 'archive must use the atomic owner-only cloud bridge');
  assert.ok(body.indexOf('window.__ksArchiveRollAtomic(') < body.indexOf('Object.assign(roll,saved)'), 'local roll must not be archived before cloud success');
  assert.ok(body.includes('لم تتم أرشفة الرول؛ بقيت البيانات كما هي'));
  assert.ok(body.includes('تبقى المادة نفسها نشطة ويمكن إضافة رول جديد لاحقاً'));
});

test('archived rolls are excluded from stock editing, manual movement, sale allocation and new invoice selectors', () => {
  assert.ok(originalApp.includes('(m.rolls||[]).filter(function(r){return r&&!r.archived;})'), 'roll editor should hide archived rolls');
  const outStart = originalApp.indexOf('function skOut(m){');
  const adjStart = originalApp.indexOf('function skAdj(m){');
  const invoiceStart = originalApp.indexOf('function skAllocPanel(');
  assert.ok(outStart >= 0 && adjStart > outStart, 'manual stock-out handler should exist');
  assert.ok(originalApp.slice(outStart, adjStart).includes('return r&&!r.archived;'), 'manual stock-out selector should hide archived rolls');
  assert.ok(invoiceStart >= 0 && originalApp.slice(invoiceStart).includes('return r&&!r.archived;'), 'invoice allocation selector should hide archived rolls');
  assert.ok(originalApp.includes('if(!r||r.archived)'), 'stale invoice roll references must fail closed');
});

test('Firebase archive bridge serializes with stock writes and updates the legacy mirror only after the owner transaction', () => {
  const sync = fs.readFileSync(path.join(__dirname, '../../../js/firebase-sync.js'), 'utf8');
  const start = sync.indexOf('window.__ksArchiveRollAtomic=function(record,rollId){');
  const end = sync.indexOf('window.__ksWarehouseTransferAtomic=', start);
  assert.ok(start >= 0 && end > start, 'atomic archive bridge should exist');
  const body = sync.slice(start, end);
  assert.ok(body.includes('validOwnerSession(uid)'));
  assert.ok(body.includes('atomicPurchasePending||atomicMovementPending||atomicSalePending'));
  assert.ok(body.includes('adapter.archiveLegacyRoll({materialId:id,rollId:String(rollId),record:record,expectedU:'));
  assert.ok(body.includes('meta.stk[id]={h:recordHash("stk",result.record),u:result.legacyStamp}'));
  assert.ok(body.includes('catch(function(error){atomicMovementPending=false;badge();throw error;}'));
});


test('material archive UI waits for owner-only atomic archive and preserves local history', () => {
  const start = originalApp.indexOf('function skMatDel(m){');
  const end = originalApp.indexOf('  function skHtmlLog', start);
  assert.ok(start >= 0 && end > start, 'material archive handler should exist');
  const body = originalApp.slice(start, end);
  assert.match(body, /window\.__ksArchiveMaterialAtomic\(staged\)/);
  assert.match(body, /Object\.assign\(m,result\.record\)/);
  assert.match(body, /ledSave\(LED\.stk\)/);
  assert.doesNotMatch(body, /skMat\.splice|skMov\.splice|skSal\.splice/);
});

test('Firebase material archive bridge serializes stock writes and updates metadata only after atomic success', () => {
  const sync = fs.readFileSync(path.join(__dirname, '../../../js/firebase-sync.js'), 'utf8');
  const start = sync.indexOf('window.__ksArchiveMaterialAtomic=function(record){');
  const end = sync.indexOf('window.__ksWarehouseTransferAtomic=', start);
  assert.ok(start >= 0 && end > start, 'atomic material archive bridge should exist');
  const body = sync.slice(start, end);
  assert.ok(body.includes('validOwnerSession(uid)'));
  assert.ok(body.includes('atomicPurchasePending||atomicMovementPending||atomicSalePending'));
  assert.ok(body.includes('adapter.archiveLegacyMaterial({materialId:id,record:record,expectedU:'));
  assert.ok(body.includes('meta.stk[id]={h:recordHash("stk",result.record),u:result.legacyStamp}'));
  assert.ok(body.includes('catch(function(error){atomicMovementPending=false;badge();throw error;}'));
});

test('warehouse transfer Firebase bridge is owner-only, serialized, and updates metadata only after atomic success', () => {
  const sync = fs.readFileSync(path.join(__dirname, '../../../js/firebase-sync.js'), 'utf8');
  const start = sync.indexOf('window.__ksWarehouseTransferAtomic=function(record,rollId,fromWarehouse,toWarehouse,operationId){');
  const end = sync.indexOf('window.__ksMovementAtomic=', start);
  assert.ok(start >= 0 && end > start, 'atomic warehouse transfer bridge should exist');
  const body = sync.slice(start, end);
  assert.ok(body.includes('validOwnerSession(uid)'));
  assert.ok(body.includes('atomicPurchasePending||atomicMovementPending||atomicSalePending'));
  assert.ok(body.includes('adapter.moveRollWarehouse({'));
  assert.ok(body.includes('fromWarehouse:String(fromWarehouse)'));
  assert.ok(body.includes('toWarehouse:String(toWarehouse)'));
  assert.ok(body.indexOf('adapter.moveRollWarehouse(') < body.indexOf('meta.stk[id]={h:recordHash("stk",result.record),u:result.legacyStamp}'));
  assert.ok(body.includes('catch(function(error){atomicMovementPending=false;badge();throw error;}'));
});
