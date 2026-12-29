// Regression guard: curtain ring density is exported by the shared measurement utility.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const calculations = require("../../../js/measurement-utils.js");

test("curtain fabric keeps the existing round-up-to-tenth rule", () => {
  assert.equal(calculations.curtainFabric("201", "2"), 4.1);
  assert.equal(calculations.curtainFabric("150", "2.5"), 3.8);
  assert.equal(calculations.curtainFabric("", "2"), 0);
  assert.equal(calculations.curtainFabric("200", ""), 0);
});
test("roller pieces retain the 25cm allowance and 2m² minimum per piece", () => {
  assert.equal(calculations.pieceArea("100", "100"), 2);
  assert.equal(calculations.pieceArea("200", "200"), 4.5);
  assert.equal(calculations.finalH("200"), 225);
  assert.equal(calculations.rollerFabric([{width:"100",height:"100"},{width:"200",height:"200"}]), 6.5);
  assert.equal(calculations.rollerFabric([]), 0);
});
test("roller sale amount, installation and product cost keep existing rounding", () => {
  assert.equal(calculations.rollerValue(6.5, "12.345"), 80.24);
  assert.equal(calculations.rollerTotal(6.5, "12.345", "15"), 95.24);
  assert.equal(calculations.rollerCost(6.5, 8.5), 55.25);
});
test("curtain rings and rod lengths preserve their existing boundary rules", () => {
  assert.equal(calculations.ringCount(2.1, 6), 14);
  assert.equal(calculations.ringCount(2, 6), 12);
  assert.equal(calculations.rodLength(0), 0);
  assert.equal(calculations.rodLength(2), 2);
  assert.equal(calculations.rodLength(2.1), 2.5);
  assert.equal(calculations.rodLength(2.5), 2.5);
  assert.equal(calculations.rodLength(2.51), 3);
});
test("main and isolated preview load the same pure calculation module", () => {
  const root = path.resolve(__dirname, "../../..");
  const main = fs.readFileSync(path.join(root, "js/measurement-utils.js"), "utf8");
  const previewHtml = fs.readFileSync(path.join(root, "roll-cut-preview/index.html"), "utf8");
  const mainApp = fs.readFileSync(path.join(root, "js/measurement-app.js"), "utf8");
  const previewApp = fs.readFileSync(path.join(root, "roll-cut-preview/js/measurement-app.js"), "utf8");
  assert.match(previewHtml, /<script src="..\/js\/measurement-utils\.js"><\/script>/);
  assert.equal(previewApp, mainApp);
  assert.match(mainApp, /measureUtils\.curtainFabric\(w\.w,w\.full\)/);
  assert.match(mainApp, /measureUtils\.rollerFabric\(pieces\)/);
  assert.match(mainApp, /measureUtils\.rollerTotal\(fabricOf\(w\),w\.pm,w\.ins\)/);
  assert.match(mainApp, /measureUtils\.rollerValue\(area,price\)/);
  assert.match(mainApp, /measureUtils\.roomFabricTotal\(r\.wins\.map\(function\(w\)\{return fabricOf\(w\);\}\)\)/);
});

test("roller piece count and curtain default lining preserve UI boundary behavior", () => {
  assert.equal(calculations.rollerPieceCount(""), 0);
  assert.equal(calculations.rollerPieceCount("0"), 0);
  assert.equal(calculations.rollerPieceCount("3"), 3);
  assert.equal(calculations.rollerPieceCount("125"), 100);
  assert.equal(calculations.curtainLiningDefault({velvet:false,chm:"2"}, 4.5), 4.5);
  assert.equal(calculations.curtainLiningDefault({velvet:true,chm:"2"}, 4.5), 2);
  assert.equal(calculations.curtainLiningDefault({velvet:true,chm:""}, 4.5), 4.5);
});

test("curtain window cost preserves velvet, lining, installation, rods and rings", () => {
  const prices = {fab:10,chf:4,vel:7,tail:2,lin:3,ltail:1,inst:5,ring:0.5};
  const window = {w:"200",velvet:false,chm:"",vlm:"",lining:false,lm:"",rl1:"2",rp1:"3"};
  const metrics = {fabric:4,hasRings:true,rings:24,layers:1,liningDefault:4};
  assert.equal(calculations.curtainWindowCost(prices,window,metrics),71);
  window.velvet = true; window.chm = "1.5"; window.vlm = "2";
  window.lining = true; window.lm = "";
  const velvetMetrics = {...metrics,liningDefault:1.5};
  assert.equal(calculations.curtainWindowCost(prices,window,velvetMetrics),57);
});
test("curtain room price preserves grouped rod lines, bases and installation totals", () => {
  const prices = {fab:10,chf:4,vel:7,tail:2,lin:3,ltail:1,inst:5,ring:0.5,bases:"2",basev:"4"};
  const windows = [
    {w:"200",velvet:false,lining:false,rl1:"2",rp1:"3"},
    {w:"150",velvet:false,lining:true,lm:"",rl1:"1.5",rp1:"3"}
  ];
  const metrics = [
    {fabric:4,hasRings:true,rings:24,layers:1,liningDefault:4},
    {fabric:3,hasRings:false,rings:0,layers:1,liningDefault:3}
  ];
  const result = calculations.curtainRoomPrice(prices,windows,metrics);
  assert.equal(result.total,136.5);
  assert.deepEqual(result.rows[6],["ثمن سياخ",3.5,3,"م",10.5]);
  assert.deepEqual(result.rows[8],["قواعد",2,4,"قاعدة",8]);
  assert.deepEqual(result.rows[9],["التركيب",2,5,"تركيب",10]);
});

test("curtain receipt allocates bases across windows and preserves exact room total", () => {
  const prices = {fab:10,chf:4,vel:7,tail:2,lin:3,ltail:1,inst:5,ring:0.5,bases:"2",basev:"4"};
  const windows = [
    {w:"200",velvet:false,lining:false,rl1:"2",rp1:"3"},
    {w:"150",velvet:false,lining:true,lm:"",rl1:"1.5",rp1:"3"}
  ];
  const metrics = [
    {fabric:4,hasRings:true,rings:24,layers:1,liningDefault:4},
    {fabric:3,hasRings:false,rings:0,layers:1,liningDefault:3}
  ];
  const room = calculations.curtainRoomPrice(prices, windows, metrics);
  const values = calculations.curtainWindowBreakdown(prices, windows, metrics, room.total);
  assert.deepEqual(values, [75, 61.5]);
  assert.equal(values.reduce((sum, value) => sum + value, 0), room.total);
  assert.deepEqual(calculations.curtainWindowBreakdown(prices, [], [], 0), []);
});


test("room fabric total preserves one-decimal aggregation for curtain and roller rooms", () => {
  assert.equal(calculations.roomFabricTotal([4.1, 3.8]), 7.9);
  assert.equal(calculations.roomFabricTotal([2.345, 1.234]), 3.6);
  assert.equal(calculations.roomFabricTotal([]), 0);
  assert.equal(calculations.roomFabricTotal(null), 0);
});

test("curtain ring density is a single shared rule for old and fresh manager screens", () => {
  const root = path.resolve(__dirname, "../../..");
  const manager = fs.readFileSync(path.join(root, "js/manager-app.js"), "utf8");
  const legacy = fs.readFileSync(path.join(root, "js/measurement-app.js"), "utf8");
  const previewHtml = fs.readFileSync(path.join(root, "roll-cut-preview/index.html"), "utf8");
  assert.equal(calculations.RINGS_PER_M, 6);
  assert.equal(calculations.ringCount(2.1, calculations.RINGS_PER_M), 14);
  assert.ok(manager.includes("U.ringCount(f,U.RINGS_PER_M)"));
  assert.ok(legacy.includes("measureUtils.ringCount(fabricOf(w),measureUtils.RINGS_PER_M)"));
  assert.match(previewHtml, /<script src="..\/js\/measurement-utils\.js"><\/script>/);
});


test("multi-layer curtain calculations preserve installation and each rod line", () => {
  const prices = {fab:10,chf:4,vel:7,tail:2,lin:3,ltail:1,inst:5,ring:0.5,bases:"0",basev:"0"};
  const window = {w:"200",velvet:false,lining:false,rl1:"2",rp1:"3",rl2:"2.5",rp2:"4",rl3:"3",rp3:"5"};
  const metrics = {fabric:4,hasRings:false,rings:0,layers:3,liningDefault:4};
  assert.equal(calculations.curtainWindowCost(prices,window,metrics),94);
  const room = calculations.curtainRoomPrice(prices,[window],[metrics]);
  assert.equal(room.total,94);
  assert.equal(room.rodMeters,7.5);
  assert.equal(room.rodCost,31);
  assert.deepEqual(room.rows[6],["ثمن سياخ",2,3,"م",6]);
  assert.deepEqual(room.rows[7],["ثمن سياخ",2.5,4,"م",10]);
  assert.deepEqual(room.rows[8],["ثمن سياخ",3,5,"م",15]);
});
