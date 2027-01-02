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


test("saved sale invoice edits are limited to price fields and require an explicit price-edit mode", () => {
  const sale = sectionBetween("function skHtmlSale()", "function skSaleUpd()");
  const save = sectionBetween("function skSaleSave()", "function skSaleVoid()");
  const line = sectionBetween("function skLineHtml(l,i,mp)", "function skAllocPanel(index)");
  assert.ok(line.includes("saved&&!priceEditing?' readonly':''"), "saved invoice price field must be read-only outside price-edit mode");
  assert.match(sale, /data-act="salepriceedit"/);
  assert.match(save, /if\(ex&&!skPriceEditMode\)/);
  assert.match(save, /if\(ex&&skPriceEditMode\)/);
  assert.match(save, /if\(!edits\.length\)/);
  assert.match(save, /window\.__ksSaleAtomic\(\{action:action,invoice:rec\}\)/);
  assert.ok(save.indexOf("window.__ksSaleAtomic(") < save.indexOf("skSal.push(rec)"), "new invoice must wait for atomic cloud confirmation before local mutation");
  assert.match(save, /لم يتم اعتماد الفاتورة؛ لم تتغير كميات المخزون/);
  assert.match(save, /if\(typeof window\.__ksSaleAtomic!=="function"\)/);
});

test("voiding a saved invoice restores its stock once; restoring it checks availability first", () => {
  const inventory = sectionBetween("var inventoryFactory=window.KhushfaInventory||function(deps){", "  var skInventory=inventoryFactory");
  const context = { window: {}, parseFloat, isFinite, String, Math };
  vm.runInNewContext(inventory + ";this.factory=inventoryFactory;", context);
  const sales = [{ id: "sale-1", void: false, lines: [{ mid: "m1", rid: "r1", q: "4" }] }];
  const factory = context.factory({
    materials: [{ id: "m1", rolls: [{ id: "r1", open: "10" }] }],
    movements: [], sales,
    round2: value => Math.round(value * 100) / 100,
    toNumber: value => Number(value) || 0
  });
  assert.equal(factory.rollStockMap()["m1|r1"], 6);
  sales[0].void = true;
  assert.equal(factory.rollStockMap()["m1|r1"], 10);
  sales[0].void = false;
  assert.equal(factory.rollStockMap()["m1|r1"], 6);
  const voidHandler = sectionBetween("function skSaleVoid()", "function skSaleSlip(s)");
  assert.match(voidHandler, /if\(restoring\)[\s\S]*?var bad=skShort/);
  assert.match(voidHandler, /window\.__ksSaleAtomic\(\{action:"state",invoice:next\}\)/);
  assert.ok(voidHandler.indexOf("window.__ksSaleAtomic(") < voidHandler.indexOf("ex.void=next.void"), "void or restore must wait for atomic cloud confirmation");
  assert.match(voidHandler, /لم يتم تغيير حالة الفاتورة أو المخزون/);
  assert.match(voidHandler, /if\(skPriceEditMode\)/);
});


test("roll archival waits for cloud confirmation and keeps the material roll record for history", () => {
  const remove = sectionBetween("function skRollDel(m,rid)", "function skMatDel(m)");
  const materialDelete = sectionBetween("function skMatDel(m)", "function skHtmlLog(mid)");
  assert.match(remove, /window\.__ksArchiveRollAtomic\(staged,rid\)/);
  assert.ok(remove.indexOf("window.__ksArchiveRollAtomic(") < remove.indexOf("Object.assign(roll,saved)"));
  assert.match(remove, /rolls:rolls\.map\(function\(item\)\{return Object\.assign\(\{\},item\);\}\)/);
  assert.match(remove, /لن تُحذف الفواتير أو حركات المخزون التاريخية/);
  assert.match(remove, /saleHistory=skSal\.filter/);
  assert.match(remove, /active=saleHistory\.filter/);
  assert.match(remove, /voided=saleHistory\.filter/);
  assert.match(remove, /لن يمكن إلغاء الفواتير الفعالة المرتبطة به أو استعادة الفواتير الملغاة/);
  assert.match(remove, /تأكيدك يعني قبول منع إلغاء\/استعادة الفواتير المرتبطة بهذا الرول/);
  assert.match(remove, /تأكيد أرشفة الرول/);
  assert.doesNotMatch(remove, /if\(saleHistory\.length\)\{[^]*?return;/);
  assert.match(materialDelete, /window\.__ksArchiveMaterialAtomic\(staged\)/);
  assert.ok(materialDelete.indexOf("window.__ksArchiveMaterialAtomic(") < materialDelete.indexOf("Object.assign(m,result.record)"));
  assert.match(materialDelete, /ledSave\(LED\.stk\)/);
  assert.match(materialDelete, /ستبقى المادة والرولات والفواتير والحركات التاريخية محفوظة/);
  assert.doesNotMatch(materialDelete, /skMat\.splice|skMov\.splice|skSal\.splice/);
});

test("the final zero-balance roll can be archived without archiving its material", () => {
  const remove = sectionBetween("function skRollDel(m,rid)", "function skMatDel(m)");
  assert.doesNotMatch(remove, /activeRolls\.length\s*<=\s*1/);
  assert.match(remove, /saleHistory=skSal\.filter/);
  assert.match(remove, /لن يمكن إلغاء الفواتير الفعالة المرتبطة به أو استعادة الفواتير الملغاة/);
  assert.match(remove, /تأكيدك يعني قبول منع إلغاء\/استعادة الفواتير المرتبطة بهذا الرول/);
  assert.match(remove, /تبقى المادة نفسها نشطة ويمكن إضافة رول جديد لاحقاً/);
});

test("archived rolls are excluded from manual stock-out and inventory-count selectors", () => {
  const out = sectionBetween("function skOut(m)", "function skAdj(m)");
  const adjust = sectionBetween("function skAdj(m)", "function skRollDel(m,rid)");
  assert.match(out, /\(m\.rolls\|\|\[\]\)\.filter\(function\(r\)\{return r&&!r\.archived;\}\)/);
  assert.match(adjust, /\(m\.rolls\|\|\[\]\)\.filter\(function\(r\)\{return r&&!r\.archived;\}\)/);
});

test("archived rolls are excluded from the active material editor list", () => {
  const editor = sectionBetween("function skHtmlMat(a)", "function skMatSave()");
  assert.match(editor, /\(m\.rolls\|\|\[\]\)\.filter\(function\(r\)\{return r&&!r\.archived;\}\)\.map/);
});

test("archived rolls cannot be selected for new sale allocations", () => {
  const panel = sectionBetween("function skAllocPanel(index)", "function skAllocateDraftLine(index)");
  const step = sectionBetween("function skAllocateStep(button)", "function skHtmlSale()");
  assert.match(panel, /\(m\.rolls\|\|\[\]\)\.filter\(function\(r\)\{return r&&!r\.archived;\}\)\.map/);
  assert.match(panel, /\(m\.rolls\|\|\[\]\)\.filter\(function\(r\)\{return r&&!r\.archived;\}\)\.map/);
  assert.match(step, /if\(!r\|\|r\.archived\)/);
});

test("purchase UI remains fail-closed until the complete stock-ledger cutover", () => {
  const purchase = sectionBetween("function skPurchaseSave()", "// Stock out and adjustments");
  assert.match(purchase, /if\(window\.KHUSHFA_STOCK_LEDGER_CUTOVER!==true\)\{skPurchaseSaveLegacy\(\);return;\}/);
  assert.match(purchase, /if\(typeof window\.__ksPurchaseAtomic!==\"function\"\)/);
  assert.ok(purchase.indexOf("window.__ksPurchaseAtomic(invoice)") < purchase.indexOf("skMat.splice"), "purchase UI must wait for the atomic cloud transaction before changing local materials");
  assert.ok(purchase.indexOf("window.__ksPurchaseAtomic(invoice)") < purchase.indexOf("skMov.splice"), "purchase UI must wait for the atomic cloud transaction before changing local movements");
  const catchBlock = purchase.slice(purchase.indexOf("}).catch(function(e){"), purchase.indexOf("}).finally(function(){"));
  assert.match(catchBlock, /لم تُحفظ فاتورة الشراء ولم يتغير المخزون/);
  assert.doesNotMatch(catchBlock, /skMat\.splice|skMov\.splice|skPur\.splice|ledSave\(/);
  assert.doesNotMatch(source, /(?:window\.)?KHUSHFA_STOCK_LEDGER_CUTOVER\s*=\s*true/);
});

test("purchase cloud bridge serializes writes and mirrors canonical and legacy purchase records atomically", () => {
  const sync = fs.readFileSync(path.join(__dirname, "..", "..", "..", "js", "firebase-sync.js"), "utf8");
  const bridgeStart = sync.indexOf("window.__ksPurchaseAtomic=function(invoice)");
  const bridgeEnd = sync.indexOf("window.__ksSaleAtomic=function(request)", bridgeStart);
  assert.ok(bridgeStart >= 0 && bridgeEnd > bridgeStart, "purchase atomic bridge must exist");
  const bridge = sync.slice(bridgeStart, bridgeEnd);
  assert.match(bridge, /validOwnerSession\(uid\)/);
  assert.ok(bridge.includes("!syncReady||!navigator.onLine"));
  assert.ok(bridge.includes("atomicPurchasePending||atomicMovementPending||atomicSalePending"));
  assert.match(bridge, /atomicPurchasePending=true/);
  assert.match(bridge, /expectedU/);
  assert.match(bridge, /adapter\.postLegacyPurchaseInvoice/);
  assert.match(bridge, /atomicPurchasePending=false/);
  assert.ok(bridge.includes(".catch(function(error)"));
});


test("purchase flow never reuses an archived material identity", () => {
  const match = source.match(/var m=nextMat\.filter\(function\(x\)\{return ([^;]+);\}\)\[0\];/);
  assert.ok(match, "purchase material identity lookup should exist");
  assert.match(match[1], /!x\.archived/);
});


test("startup normalization does not merge or rewrite archived material history", () => {
  const ensureRolls = sectionBetween("function skEnsureRolls()", "skEnsureRolls();");
  assert.match(ensureRolls, /m\.archived===true/);
  const ensureCosts = sectionBetween("function skEnsureRollCosts()", "skEnsureRollCosts();");
  assert.match(ensureCosts, /m\.archived===true/);
});
