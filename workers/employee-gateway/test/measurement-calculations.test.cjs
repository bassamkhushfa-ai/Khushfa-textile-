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
  const preview = fs.readFileSync(path.join(root, "roll-cut-preview/js/measurement-utils.js"), "utf8");
  const mainApp = fs.readFileSync(path.join(root, "js/measurement-app.js"), "utf8");
  const previewApp = fs.readFileSync(path.join(root, "roll-cut-preview/js/measurement-app.js"), "utf8");
  assert.equal(preview, main);
  assert.equal(previewApp, mainApp);
  assert.match(mainApp, /measureUtils\.curtainFabric\(w\.w,w\.full\)/);
  assert.match(mainApp, /measureUtils\.rollerFabric\(pieces\)/);
  assert.match(mainApp, /measureUtils\.rollerTotal\(fabricOf\(w\),w\.pm,w\.ins\)/);
});
