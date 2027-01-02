"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadAdapter(session) {
  const calls = { writes: [], query: null };
  const db = { name: "test-db" };
  const firestoreApi = {
    collection(_db, ...segments) { return { path: segments.join("/") }; },
    doc(collectionRef) { return { path: collectionRef.path + "/auto-record", id: "auto-record" }; },
    async setDoc(ref, data) { calls.writes.push({ path: ref.path, data }); },
    serverTimestamp() { return "SERVER_TIMESTAMP"; },
    orderBy(field, direction) { return { kind: "orderBy", field, direction }; },
    limit(count) { return { kind: "limit", count }; },
    query(collectionRef, ...constraints) {
      calls.query = { path: collectionRef.path, constraints };
      return calls.query;
    },
    async getDocs(query) {
      assert.equal(query, calls.query);
      return {
        docs: [{
          id: "record-1",
          data: () => ({
            type: "curtain", title: "غرفة الجلوس", payload: { rooms: [] },
            result: { total: 125 }, createdAt: "created", updatedAt: "updated"
          })
        }]
      };
    }
  };
  const window = {
    KHUSHFA_FIREBASE: { db, firestoreApi, session }
  };
  const source = fs.readFileSync(path.resolve(__dirname, "../../../js/measurement-records.js"), "utf8");
  vm.runInNewContext(source, { window, TextEncoder, JSON, Error, String, Object, Array });
  return { api: window.KhushfaMeasurementRecords, calls };
}

test("manager measurement save writes only to the manager store namespace", async () => {
  const { api, calls } = loadAdapter({ uid: "manager-1", role: "owner" });
  const id = await api.save({
    type: "curtain", title: "غرفة الجلوس",
    payload: { rooms: [{ name: "صالون" }] }, result: { total: 125 }
  });
  assert.equal(id, "auto-record");
  assert.equal(calls.writes.length, 1);
  assert.equal(calls.writes[0].path, "stores/manager-1/measurementRecords/auto-record");
  assert.deepEqual(JSON.parse(JSON.stringify(calls.writes[0].data)), {
    recordId: "auto-record", ownerUid: "manager-1", type: "curtain",
    title: "غرفة الجلوس", payload: { rooms: [{ name: "صالون" }] },
    result: { total: 125 }, schemaVersion: 1,
    createdAt: "SERVER_TIMESTAMP", updatedAt: "SERVER_TIMESTAMP"
  });
});

test("manager measurement list reads only the current store and caps results", async () => {
  const { api, calls } = loadAdapter({ uid: "manager-2", role: "owner" });
  const rows = await api.list();
  assert.equal(calls.query.path, "stores/manager-2/measurementRecords");
  assert.deepEqual(calls.query.constraints.map(x => x.kind), ["orderBy", "limit"]);
  assert.deepEqual(calls.query.constraints[0], { kind: "orderBy", field: "updatedAt", direction: "desc" });
  assert.deepEqual(calls.query.constraints[1], { kind: "limit", count: 50 });
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [{
    id: "record-1", type: "curtain", title: "غرفة الجلوس",
    result: { total: 125 }, createdAt: "created", updatedAt: "updated",
    payload: { rooms: [] }
  }]);
});

test("employee and missing sessions cannot save or list manager measurements", async () => {
  // The adapter trusts the manager session produced by secure startup.
  // Inactive store membership is enforced separately by Firestore rules tests.
  for (const session of [
    { uid: "employee-1", role: "employee" },
    null
  ]) {
    const { api, calls } = loadAdapter(session);
    await assert.rejects(() => api.list(), /manager_measurement_store_required/);
    await assert.rejects(() => api.save({
      type: "roller", title: "اختبار", payload: {}, result: {}
    }), /manager_measurement_store_required/);
    assert.equal(calls.writes.length, 0);
  }
});

test("measurement adapter rejects invalid record shapes before writing", async () => {
  const { api, calls } = loadAdapter({ uid: "manager-1", role: "owner" });
  for (const record of [
    null,
    { type: "sofa", title: "x", payload: {}, result: {} },
    { type: "roller", title: "x", payload: [], result: {} },
    { type: "roller", title: "x", payload: {}, result: [] },
    { type: "roller", title: " ", payload: {}, result: {} }
  ]) {
    await assert.rejects(() => api.save(record));
  }
  assert.equal(calls.writes.length, 0);
});
