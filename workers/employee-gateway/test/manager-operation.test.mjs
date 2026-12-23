import test from "node:test";
import assert from "node:assert/strict";
import { commitOwnerOperation } from "../src/manager-operation.mjs";

function base(overrides = {}) {
  const events = [];
  const options = {
    enabled: true,
    online: true,
    idempotencyKey: "manager_op_12345678",
    operation: "sale.create",
    payload: { sale: { lines: [] } },
    getIdToken: async () => { events.push("token"); return "verified-id-token"; },
    sendOperation: async ({ token, request }) => {
      events.push("send:" + token + ":" + request.idempotencyKey);
      return { ok: true, idempotencyKey: request.idempotencyKey, receipt: { operationId: request.idempotencyKey, status: "committed", recordId: "emp_manager_op_1", revision: 8 } };
    },
    applyCommittedResult: async result => { events.push("apply:" + result.receipt.revision); },
    preserveDraft: async request => { events.push("draft:" + request.idempotencyKey); }
  };
  return { options: { ...options, ...overrides }, events };
}

test("offline manager operation is rejected before auth, network, or local mutation", async () => {
  const { options, events } = base({ online: false });
  await assert.rejects(() => commitOwnerOperation(options), { code: "internet_connection_required", status: 503 });
  assert.deepEqual(events, []);
});

test("does not apply local state until a valid server acknowledgement", async () => {
  const { options, events } = base();
  const receipt = await commitOwnerOperation(options);
  assert.deepEqual(events, ["token", "send:verified-id-token:manager_op_12345678", "apply:8"]);
  assert.equal(receipt.recordId, "emp_manager_op_1");
});

test("server outage preserves the draft and never mutates local state", async () => {
  const { options, events } = base({ sendOperation: async () => { events.push("send"); throw new Error("offline"); } });
  await assert.rejects(() => commitOwnerOperation(options), { code: "server_commit_unavailable", status: 503 });
  assert.deepEqual(events, ["token", "send", "draft:manager_op_12345678"]);
});

test("malformed or mismatched acknowledgement preserves draft and rejects local commit", async () => {
  const { options, events } = base({ sendOperation: async () => ({ ok: true, idempotencyKey: "other", receipt: {} }) });
  await assert.rejects(() => commitOwnerOperation(options), { code: "invalid_server_acknowledgement", status: 502 });
  assert.deepEqual(events, ["token", "draft:manager_op_12345678"]);
});

test("retries use the same idempotency key and do not apply before acknowledgement", async () => {
  const { options, events } = base();
  const first = await commitOwnerOperation(options);
  const second = await commitOwnerOperation(options);
  assert.equal(first.recordId, second.recordId);
  assert.equal(events.filter(x => x.startsWith("send:")).length, 2);
  assert.equal(events.filter(x => x.startsWith("apply:")).length, 2);
  assert.ok(events.indexOf("apply:8") > events.indexOf("send:verified-id-token:manager_op_12345678"));
});

test("disabled gateway and missing manager authentication fail closed", async () => {
  const disabled = base({ enabled: false });
  await assert.rejects(() => commitOwnerOperation(disabled.options), { code: "employee_gateway_disabled" });
  const unauth = base({ getIdToken: async () => null });
  await assert.rejects(() => commitOwnerOperation(unauth.options), { code: "manager_auth_required" });
  assert.equal(unauth.events.includes("apply:8"), false);
});

test("deep-freezes a detached manager request and keeps the commit error if draft storage fails", async () => {
  const payload = { sale: { lines: [{ quantity: 3 }] } };
  let sent;
  const { options } = base({
    payload,
    sendOperation: async ({ request }) => { sent = request; throw new Error("transport"); },
    preserveDraft: async () => { throw new Error("storage_full"); }
  });
  await assert.rejects(() => commitOwnerOperation(options), { code: "server_commit_unavailable", status: 503 });
  assert.notEqual(sent.payload, payload);
  assert.equal(Object.isFrozen(sent.payload.sale.lines), true);
  assert.equal(Object.isFrozen(sent.payload.sale.lines[0]), true);
  payload.sale.lines[0].quantity = 999;
  assert.equal(sent.payload.sale.lines[0].quantity, 3);
});

test("does not apply local state for a receipt that is not committed or belongs to another operation", async () => {
  for (const receipt of [
    { operationId: "manager_op_12345678", status: "pending", revision: 8 },
    { operationId: "another_operation_123", status: "committed", revision: 8 }
  ]) {
    const { options, events } = base({
      sendOperation: async ({ request }) => ({
        ok: true, idempotencyKey: request.idempotencyKey, receipt
      })
    });
    await assert.rejects(() => commitOwnerOperation(options), {
      code: "invalid_server_acknowledgement", status: 502
    });
    assert.equal(events.some(event => event.startsWith("apply:")), false);
    assert.deepEqual(events.slice(-1), ["draft:manager_op_12345678"]);
  }
});


test("preserves a committed operation for idempotent local reconciliation when local apply fails", async () => {
  const { options, events } = base({
    applyCommittedResult: async () => { events.push("apply-failed"); throw new Error("local_storage_failed"); },
    preserveDraft: async (request, cause) => {
      events.push("draft:" + request.idempotencyKey + ":" + cause.code + ":" + cause.committedReceipt.status);
    }
  });
  await assert.rejects(() => commitOwnerOperation(options), {
    code: "local_apply_failed", status: 503
  });
  assert.deepEqual(events, [
    "token",
    "send:verified-id-token:manager_op_12345678",
    "apply-failed",
    "draft:manager_op_12345678:local_apply_failed:committed"
  ]);
});
