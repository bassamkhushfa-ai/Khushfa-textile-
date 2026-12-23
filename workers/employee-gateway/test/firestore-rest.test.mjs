import test from "node:test";
import assert from "node:assert/strict";
import { createFirestoreRestClient } from "../src/firestore-rest.mjs";

function fakeFetch(script) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body, authorization: options.headers.authorization });
    const response = await script({ url, body, calls });
    return { ok: response.status >= 200 && response.status < 300, status: response.status, json: async () => response.payload };
  };
  return { fetchImpl, calls };
}
const docName = "projects/test-project/databases/(default)/documents/users/owner/stk/m1";

test("reads legacy docs in transaction then commits a create-only wrapper", async () => {
  const { fetchImpl, calls } = fakeFetch(async ({ url }) => {
    if (url.endsWith(":beginTransaction")) return { status: 200, payload: { transaction: "tx1" } };
    if (url.endsWith(":batchGet")) return { status: 200, payload: [{ found: { name: docName, updateTime: "t1", fields: { u: { integerValue: "1" }, del: { booleanValue: false }, d: { stringValue: "{\"id\":\"m1\"}" } } } }] };
    if (url.endsWith(":commit")) return { status: 200, payload: { writeResults: [{}] } };
    throw new Error("unexpected endpoint " + url);
  });
  const db = createFirestoreRestClient({ projectId: "test-project", accessToken: "owner-token", emulatorHost: "127.0.0.1:8080", fetchImpl });
  const value = await db.runTransaction(async tx => {
    const current = await tx.get("users/owner/stk/m1");
    assert.equal(current.data.d, '{"id":"m1"}');
    tx.create("users/owner/sal/emp_sale1", { u: 10, del: false, d: '{"id":"emp_sale1"}' });
    return { ok: true };
  });
  assert.deepEqual(value, { ok: true });
  assert.equal(calls[0].body.options.readWrite !== undefined, true);
  assert.equal(calls[1].body.transaction, "tx1");
  assert.equal(calls[2].body.writes[0].currentDocument.exists, false);
  assert.equal(calls[2].body.writes[0].update.name.endsWith("/users/owner/sal/emp_sale1"), true);
  assert.ok(calls.every(call => call.authorization === "Bearer owner-token"));
});

test("queries a legacy collection inside the same transaction", async () => {
  const { fetchImpl, calls } = fakeFetch(async ({ url }) => {
    if (url.endsWith(":beginTransaction")) return { status: 200, payload: { transaction: "tx2" } };
    if (url.endsWith(":runQuery")) return { status: 200, payload: [{ document: { name: docName, updateTime: "t1", fields: { u: { integerValue: "1" } } } }] };
    if (url.endsWith(":commit")) return { status: 200, payload: { writeResults: [] } };
    throw new Error("unexpected endpoint " + url);
  });
  const db = createFirestoreRestClient({ projectId: "test-project", accessToken: "owner-token", fetchImpl });
  const result = await db.runTransaction(async tx => {
    const docs = await tx.list("users/owner", "stk");
    assert.equal(docs.length, 1);
    assert.equal(docs[0].id, "m1");
    return docs.length;
  });
  assert.equal(result, 1);
  assert.ok(calls.some(call => call.url.endsWith("/users/owner:runQuery") && call.body.structuredQuery.from[0].collectionId === "stk"));
});

test("rejects any read after the first queued write", async () => {
  const { fetchImpl } = fakeFetch(async ({ url }) => {
    if (url.endsWith(":beginTransaction")) return { status: 200, payload: { transaction: "tx3" } };
    if (url.endsWith(":rollback")) return { status: 200, payload: {} };
    throw new Error("unexpected endpoint " + url);
  });
  const db = createFirestoreRestClient({ projectId: "test-project", accessToken: "owner-token", fetchImpl });
  await assert.rejects(() => db.runTransaction(async tx => {
    tx.create("users/owner/sal/s1", { d: "x" });
    await tx.get("users/owner/stk/m1");
  }), { code: "transaction_read_after_write" });
});

test("retries an aborted transaction using fresh transaction id", async () => {
  let attempts = 0;
  const { fetchImpl, calls } = fakeFetch(async ({ url }) => {
    if (url.endsWith(":beginTransaction")) return { status: 200, payload: { transaction: "tx" + (++attempts) } };
    if (url.endsWith(":commit") && attempts === 1) return { status: 409, payload: { error: { status: "ABORTED" } } };
    if (url.endsWith(":commit")) return { status: 200, payload: { writeResults: [] } };
    if (url.endsWith(":rollback")) return { status: 200, payload: {} };
    throw new Error("unexpected endpoint " + url);
  });
  const db = createFirestoreRestClient({ projectId: "test-project", accessToken: "owner-token", fetchImpl });
  const result = await db.runTransaction(async (tx, meta) => {
    tx.create("users/owner/employeeOperations/op1", { attempt: meta.attempt });
    return meta.attempt;
  });
  assert.equal(result, 2);
  assert.equal(calls.filter(call => call.url.endsWith(":beginTransaction")).length, 2);
});

test("uses update-time preconditions and rejects missing preconditions", async () => {
  const { fetchImpl, calls } = fakeFetch(async ({ url }) => {
    if (url.endsWith(":beginTransaction")) return { status: 200, payload: { transaction: "tx4" } };
    if (url.endsWith(":commit")) return { status: 200, payload: { writeResults: [] } };
    throw new Error("unexpected endpoint " + url);
  });
  const db = createFirestoreRestClient({ projectId: "test-project", accessToken: "owner-token", fetchImpl });
  await assert.rejects(() => db.runTransaction(async tx => tx.replace("users/owner/stk/m1", { u: 2 }, null)), { code: "firestore_update_time_required" });
  await db.runTransaction(async tx => { tx.replace("users/owner/stk/m1", { u: 2 }, "update-1"); });
  assert.equal(calls.at(-1).body.writes[0].currentDocument.updateTime, "update-1");
});
