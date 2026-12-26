"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadPublisher() {
  const sandbox = { window: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../../../js/employee-catalog-publisher.js"), "utf8"),
    sandbox
  );
  return sandbox.window.KHUSHFA_EMPLOYEE_CATALOG_PUBLISHER;
}

function row(id = "m1__r1") {
  return {
    catalogId: id, materialId: "m1", materialName: "بالمن 1",
    groupName: "بالمن", materialNumber: "1", rollId: "r1",
    rollLabel: "رول 15", availableQuantity: 15, unit: "m",
    warehouseNumber: 1, wholesalePrice: 12, retailPrice: 15,
    active: true, updatedAt: new Date("2026-12-26T10:00:00Z")
  };
}

function fixture(currentGeneration = 0) {
  const writes = [];
  let transactionCalls = 0;
  const metaRef = { path: "workspaces/ws1/employeeCatalogMeta/current" };
  const api = {
    doc(_db, ...parts) { return { path: parts.join("/") }; },
    serverTimestamp() { return "SERVER_TIMESTAMP"; },
    async runTransaction(_db, callback) {
      transactionCalls++;
      return callback({
        async get(ref) {
          assert.equal(ref.path, metaRef.path);
          return {
            exists: () => currentGeneration > 0,
            data: () => ({ activeGeneration: currentGeneration })
          };
        },
        set(ref, data) { writes.push({ path: ref.path, data }); }
      });
    }
  };
  const session = Object.freeze({ uid: "owner1", workspaceId: "ws1", role: "owner" });
  return {
    writes,
    get transactionCalls() { return transactionCalls; },
    context: { session, firestoreApi: api, db: {} }
  };
}

test("publishes all rows and the active pointer in one transaction", async () => {
  const publisher = loadPublisher();
  const f = fixture(4);
  const result = await publisher.publish({
    context: f.context,
    projection: { readOnly: true, documents: [row(), row("m2__r2")] }
  });
  assert.equal(result.generation, 5);
  assert.equal(result.rowCount, 2);
  assert.equal(f.transactionCalls, 1);
  assert.equal(f.writes.length, 3);
  assert.ok(f.writes.some(x => x.path.endsWith("employeeCatalogGenerations/5/rolls/m1__r1")));
  const pointer = f.writes.find(x => x.path.endsWith("employeeCatalogMeta/current"));
  assert.equal(pointer.data.activeGeneration, 5);
  assert.equal(pointer.data.activeGenerationId, "5");
  assert.equal(pointer.data.rowCount, 2);
  for (const write of f.writes) {
    assert.equal("buyPrice" in write.data, false);
    assert.equal("profit" in write.data, false);
  }
});

test("an empty projection publishes an empty generation atomically", async () => {
  const publisher = loadPublisher();
  const f = fixture(0);
  const result = await publisher.publish({
    context: f.context,
    projection: { readOnly: true, documents: [] }
  });
  assert.equal(result.generation, 1);
  assert.equal(result.rowCount, 0);
  assert.equal(f.writes.length, 1);
});

test("refuses catalogs above the safe transaction write ceiling before writing", async () => {
  const publisher = loadPublisher();
  const f = fixture();
  const documents = Array.from({ length: 400 }, (_, i) => row("m" + i + "__r1"));
  await assert.rejects(
    publisher.publish({ context: f.context, projection: { readOnly: true, documents } }),
    /employee_catalog_exceeds_atomic_publish_limit/
  );
  assert.equal(f.transactionCalls, 0);
  assert.equal(f.writes.length, 0);
});

test("rejects unverified employee sessions and private financial fields", async () => {
  const publisher = loadPublisher();
  const f = fixture();
  const employee = {
    ...f.context,
    session: Object.freeze({ uid: "employee1", workspaceId: "ws1", role: "employee" })
  };
  await assert.rejects(
    publisher.publish({ context: employee, projection: { readOnly: true, documents: [] } }),
    /verified_owner_session_required/
  );
  await assert.rejects(
    publisher.publish({ context: f.context, projection: { readOnly: true, documents: [row()] .map(x => ({ ...x, buyPrice: 4 })) } }),
    /forbidden_employee_catalog_field/
  );
  assert.equal(f.transactionCalls, 0);
});
