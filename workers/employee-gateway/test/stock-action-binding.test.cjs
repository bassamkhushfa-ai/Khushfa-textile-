const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "..", "..", "js", "measurement-app.js"), "utf8");

function sectionBetween(start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `missing source section: ${start}`);
  const to = source.indexOf(end, from);
  assert.notEqual(to, -1, `missing source boundary: ${end}`);
  return source.slice(from, to);
}

test("stock and sales action binder searches descendants of the supplied root", () => {
  const binder = sectionBetween("function skBindActions(root)", "window.__skRefresh");
  assert.match(binder, /root\.querySelectorAll\("\[data-act\]"\)/);
  assert.doesNotMatch(binder, /querySelectorAll\("#stkView\s+\[data-act\]"\)/);
  assert.match(binder, /if\(btn\.__skActionBound\)return/);
  assert.match(binder, /btn\.addEventListener\("click"/);
});

test("stock and sales action handler safely dispatches enabled buttons", () => {
  const binder = sectionBetween("function skBindActions(root)", "window.__skRefresh");
  assert.match(binder, /e\.preventDefault\(\)/);
  assert.match(binder, /e\.stopPropagation\(\)/);
  assert.match(binder, /if\(btn\.disabled\)return/);
  assert.match(binder, /skAct\(btn\.getAttribute\("data-act"\),btn\)/);
});

test("roll selection and cut confirmation controls remain connected to their handlers", () => {
  const allocation = sectionBetween("function skAllocPanel(index)", "function skHtmlSale()");
  const actions = sectionBetween("function skAct(a,b)", "/* Price fields:");
  assert.match(allocation, /data-act="allocstep"/);
  assert.match(allocation, /data-act="alloccancel"/);
  assert.match(allocation, /data-alloc-rid/);
  assert.match(allocation, /data-alloc-q/);
  assert.match(actions, /a==="alloc"[^]*?skAllocateDraftLine\(ai\)/);
  assert.match(actions, /a==="allocstep"\)\s*\{\s*skAllocateStep\(\);?\s*\}/);
  assert.match(actions, /a==="alloccancel"\)\{skAlloc=null;skRender\(\);\}/);
});
