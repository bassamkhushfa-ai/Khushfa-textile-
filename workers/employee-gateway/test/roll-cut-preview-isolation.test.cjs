const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../../../roll-cut-test.html'), 'utf8');
const js = fs.readFileSync(path.join(__dirname, '../../../roll-cut-test.js'), 'utf8');

test('roll-cut test page is isolated from production authentication and Firebase', () => {
  assert.match(html, /roll-cut-test\.js/);
  assert.doesNotMatch(html, /(?:src|href)=.{0,3}(?:secure-startup|firebase-sync|firebase-app|firebase-auth|firebase-firestore)/i);
  assert.match(html, /بيانات وهمية/);
  assert.match(html, /لا تتصل بحسابك ولا بقاعدة Firebase/);
  assert.doesNotMatch(js, /fetch\s*\(|XMLHttpRequest|indexedDB|localStorage|sessionStorage|firebase/i);
});

test('roll-cut harness uses delegated clicks for dynamic action buttons', () => {
  assert.match(js, /root\.addEventListener\("click"/);
  assert.match(js, /e\.target\.closest\("\[data-act\]"/);
  assert.match(js, /root\.contains\(button\)/);
  assert.match(js, /handleAction\(button\.getAttribute\("data-act"\),button\)/);
});

test('roll-cut harness checks roll availability and completes a split across rolls', () => {
  assert.match(js, /qty>max\+0\.0001/);
  assert.match(js, /state\.remaining<=0\.0001/);
  assert.match(js, /state\.allocated\.push/);
  assert.match(js, /تم تأكيد 12 متراً/);
});
