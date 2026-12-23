import test from "node:test";
import assert from "node:assert/strict";
import { createManagerGatewaySender } from "../src/gateway-client.mjs";

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("manager sender maps the operation contract and returns a normalized acknowledgement", async () => {
  let sent;
  const send = createManagerGatewaySender({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async (url, init) => {
      sent = { url, init, body: JSON.parse(init.body) };
      return response(200, {
        ok: true,
        operationId: "manager_op_12345678",
        receipt: { revision: 12, status: "committed" }
      });
    }
  });
  const result = await send({
    token: "firebase-id-token",
    request: {
      idempotencyKey: "manager_op_12345678",
      operation: "stock.movement",
      payload: { expectedRevision: 11, changes: [{ collection: "mov", id: "move_1", record: { q: 2 } }] }
    }
  });
  assert.equal(sent.url, "https://khushfa-worker.example.workers.dev/api/manager/operations");
  assert.equal(sent.init.method, "POST");
  assert.equal(sent.init.credentials, "omit");
  assert.equal(sent.init.redirect, "error");
  assert.equal(sent.init.headers.authorization, "Bearer firebase-id-token");
  assert.deepEqual(sent.body, {
    operationId: "manager_op_12345678",
    operationType: "stock.movement",
    expectedRevision: 11,
    changes: [{ collection: "mov", id: "move_1", record: { q: 2 } }]
  });
  assert.deepEqual(result, {
    ok: true,
    idempotencyKey: "manager_op_12345678",
    receipt: { revision: 12, status: "committed" }
  });
});

test("non-success response returns the safe gateway error code", async () => {
  const send = createManagerGatewaySender({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(409, { ok: false, error: "stock_revision_conflict" })
  });
  await assert.rejects(() => send({
    token: "token",
    request: { idempotencyKey: "manager_op_12345678", operation: "sale.create", payload: { expectedRevision: 1, changes: [{ collection: "mov", id: "move_1", record: { q: 1 } }] } }
  }), { code: "stock_revision_conflict", status: 409 });
});

test("transport failures fail closed", async () => {
  const send = createManagerGatewaySender({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => { throw new Error("network"); }
  });
  await assert.rejects(() => send({
    token: "token",
    request: { idempotencyKey: "manager_op_12345678", operation: "sale.create", payload: { expectedRevision: 1, changes: [{ collection: "mov", id: "move_1", record: { q: 1 } }] } }
  }), { code: "gateway_transport_unavailable", status: 503 });
});

test("rejects insecure endpoints, invalid tokens and malformed operation payloads", async () => {
  assert.throws(() => createManagerGatewaySender({ endpoint: "http://example.com" }), {
    code: "gateway_endpoint_must_use_https"
  });
  const send = createManagerGatewaySender({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(200, {})
  });
  await assert.rejects(() => send({
    token: "",
    request: { idempotencyKey: "manager_op_12345678", operation: "sale.create", payload: { expectedRevision: 1, changes: [{ collection: "mov", id: "move_1", record: { q: 1 } }] } }
  }), { code: "manager_auth_required" });
  await assert.rejects(() => send({
    token: "token",
    request: { idempotencyKey: "bad", operation: "sale.create", payload: {} }
  }), { code: "invalid_idempotency_key" });
  await assert.rejects(() => send({
    token: "token",
    request: { idempotencyKey: "manager_op_12345678", operation: "", payload: {} }
  }), { code: "invalid_manager_request" });
});

test("mismatched server operation ID is never acknowledged", async () => {
  const send = createManagerGatewaySender({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(200, {
      ok: true,
      operationId: "different_operation",
      receipt: { revision: 2 }
    })
  });
  await assert.rejects(() => send({
    token: "token",
    request: { idempotencyKey: "manager_op_12345678", operation: "sale.create", payload: { expectedRevision: 1, changes: [{ collection: "mov", id: "move_1", record: { q: 1 } }] } }
  }), { code: "gateway_operation_rejected", status: 502 });
});
