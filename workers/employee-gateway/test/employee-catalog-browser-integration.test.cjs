"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "../../../js");
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "employee-catalog-stock-audit.js"), "utf8"), sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "employee-catalog-mapper.js"), "utf8"), sandbox);

test("browser mapper converts the real KAPP snapshot keys into a safe roll catalog", () => {
  assert.equal(typeof sandbox.KhushfaStockAudit.auditStock, "function");
  assert.equal(typeof sandbox.KhushfaEmployeeCatalogMapper.buildEmployeeCatalogProjection, "function");
  const snapshot = {
    stk: [{
      id: "m1", gid: "g1", name: "بالمن 1", num: "1", warehouse: "1",
      ws: "12.5", rt: "15", buy: "4",
      rolls: [{ id: "r1", name: "رول 15", open: "20", warehouse: "2" }]
    }],
    stkg: [{ id: "g1", name: "بالمن" }],
    mov: [{ id: "v1", mid: "m1", rid: "r1", t: "out", q: "2" }],
    sal: [{ id: "s1", void: false, lines: [] }]
  };
  const updatedAt = vm.runInContext('new Date("2026-12-26T12:00:00.000Z")', sandbox);
  const result = sandbox.KhushfaEmployeeCatalogMapper.buildEmployeeCatalogProjection({
    materials: snapshot.stk,
    groups: snapshot.stkg,
    movements: snapshot.mov,
    sales: snapshot.sal
  }, { updatedAt });
  assert.equal(result.readOnly, true);
  assert.equal(result.documents.length, 1);
  assert.equal(result.documents[0].catalogId, "m1__r1");
  assert.equal(result.documents[0].availableQuantity, 18);
  assert.equal(result.documents[0].warehouseNumber, 2);
  assert.equal(result.documents[0].wholesalePrice, 12.5);
  assert.equal(result.documents[0].retailPrice, 15);
  assert.equal("buy" in result.documents[0], false);
  assert.equal("profit" in result.documents[0], false);
});

test("owner UI refuses to publish until server-backed sync is ready", () => {
  const manager = fs.readFileSync(path.join(root, "manager-sale-requests.js"), "utf8");
  assert.match(manager, /window\.KHUSHFA_SYNC_STATUS\(\)/);
  assert.match(manager, /syncStatus\.ready !== true/);
  assert.match(manager, /materials: snapshot\.stk/);
  assert.match(manager, /groups: snapshot\.stkg/);
  assert.match(manager, /movements: snapshot\.mov/);
  assert.match(manager, /sales: snapshot\.sal/);
  assert.match(manager, /KHUSHFA_EMPLOYEE_CATALOG_PUBLISHER\.publish/);
});
