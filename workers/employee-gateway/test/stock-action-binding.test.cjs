const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "..", "..", "js", "measurement-app.js"), "utf8");

function sectionBetween(start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `missing source section: ${start}`);
  const to = source.indexOf(end, from);
  assert.notEqual(to, -1, `missing source boundary: ${end}`);
  return source.slice(from, to);
}

test("stock action binder installs one delegated handler on the supplied root", () => {
  const binder = sectionBetween("function skBindActions(root)", "window.__skRefresh");
  assert.match(binder, /root\.addEventListener\("click"/);
  assert.match(binder, /e\.target\.closest\("\[data-act\]"/);
  assert.match(binder, /root\.contains\(target\)/);
  assert.match(binder, /root\.__skDelegatedActionsBound/);
  assert.match(binder, /if\(!target\|\|!root\.contains\(target\)\|\|target\.disabled\)return/);
});

test("stock action handler safely dispatches enabled dynamic controls", () => {
  const binder = sectionBetween("function skBindActions(root)", "window.__skRefresh");
  assert.match(binder, /e\.preventDefault\(\)/);
  assert.match(binder, /e\.stopPropagation\(\)/);
  assert.match(binder, /skAct\(target\.getAttribute\("data-act"\),target\)/);
});

test("roll selection and cut confirmation controls remain connected to their handlers", () => {
  const allocation = sectionBetween("function skAllocPanel(index)", "function skHtmlSale()");
  const actions = sectionBetween("function skAct(a,b)", "/* Price fields:");
  assert.match(allocation, /data-act="allocstep"/);
  assert.match(allocation, /data-act="alloccancel"/);
  assert.match(allocation, /data-alloc-rid/);
  assert.match(allocation, /data-alloc-q/);
  assert.match(actions, /a==="alloc"[^]*?skAllocateDraftLine\(ai\)/);
  assert.match(actions, /a==="allocstep"\)\{skAllocateStep\(b\);\}/);
  assert.match(actions, /a==="alloccancel"\)\{skAlloc=null;skRender\(\);\}/);
});


test("delegated stock action binder dispatches dynamic descendant controls", () => {
  const binder = sectionBetween("function skBindActions(root)", "window.__skRefresh");
  const calls = [];
  let clickHandler = null;
  const target = {
    disabled: false,
    getAttribute(name) { return name === "data-act" ? "allocstep" : null; },
    closest(selector) { return selector === "[data-act]" ? this : null; }
  };
  const root = {
    __skDelegatedActionsBound: false,
    addEventListener(type, handler) { if (type === "click") clickHandler = handler; },
    contains(node) { return node === target; }
  };
  vm.runInNewContext(binder + "; skBindActions(root);", {
    root, skAct(action, button) { calls.push({ action, button }); },
    alert(message) { throw new Error(message); }, console
  });
  assert.equal(typeof clickHandler, "function");
  let prevented = false, stopped = false;
  clickHandler({ target, preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "allocstep");
  assert.equal(calls[0].button, target);
  vm.runInNewContext(binder + "; skBindActions(root);", {
    root, skAct() { calls.push("duplicate"); }, alert() { throw new Error("unexpected"); }, console
  });
  assert.equal(calls.length, 1);
});

test("sale line quantity field closes before price and keeps roll allocation inside its material row", () => {
  const line = sectionBetween("function skLineHtml(l,i,mp)", "function skAllocPanel(index)");
  const quantity = line.indexOf("placeholder=\"أدخل الكمية\"");
  const price = line.indexOf("<div><label>سعر المتر");
  assert.ok(quantity >= 0 && price > quantity, "quantity field must precede price field");
  assert.ok(line.slice(quantity, price).includes("+'></div>'"), "quantity wrapper must close before the price wrapper");
  assert.match(line, /data-i=/);
  const priceEnd = line.indexOf("ل.س جديدة</small>");
  const liveTotal = line.indexOf('data-lt', priceEnd);
  const allocateButton = line.indexOf('data-act="alloc"', priceEnd);
  const allocationPanel = line.indexOf("skAllocPanel(i)", priceEnd);
  const rowClose = line.indexOf("+'</div>';", allocationPanel);
  assert.ok(priceEnd > price && liveTotal > priceEnd, "price wrapper must close before the live line total");
  assert.ok(line.slice(priceEnd, liveTotal).includes("</small></div>'"), "price wrapper must close without closing the material row");
  assert.ok(!line.slice(priceEnd, liveTotal).includes("</small></div></div>"), "material row must remain open for allocation controls");
  assert.ok(allocateButton > liveTotal && allocationPanel > allocateButton, "roll allocation button and panel must be inside the material row");
  assert.ok(rowClose > allocationPanel, "material row must close after the allocation panel");
});
