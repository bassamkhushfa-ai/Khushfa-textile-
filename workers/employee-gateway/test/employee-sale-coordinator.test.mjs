import test from "node:test";
import assert from "node:assert/strict";
import { commitEmployeeCashSale } from "../src/employee-sale-coordinator.mjs";

const sale = Object.freeze({
  idempotencyKey: "sale_key_0001",
  date: "2026-12-23",
  kind: "ws",
  customerName: "Cash customer",
  phone: "",
  note: "",
  discount: 0,
  paid: 100,
  lines: [{ itemId: "material_01", rollId: "roll_0001", quantity: 2, unitPrice: 50 }]
});
const receipt = Object.freeze({
  operationId: "sale_key_0001", saleId: "emp_sale_key_0001",
  invoiceNumber: "42", total: 100, paid: 100, remaining: 0, status: "committed"
});

test("applies local receipt only after a committed server acknowledgement", async () => {
  const order = [];
  const result = await commitEmployeeCashSale({
    enabled: true, online: true, sale,
    getIdToken: async () => { order.push("token"); return "firebase-token"; },
    sendSale: async ({ token, sale: sent }) => {
      assert.equal(token, "firebase-token");
      assert.deepEqual(sent, sale);
      assert.equal(Object.isFrozen(sent), true);
      order.push("server-committed");
      return { ok: true, idempotencyKey: sale.idempotencyKey, receipt };
    },
    applyCommittedReceipt: async value => { assert.equal(value, receipt); order.push("apply"); }
  });
  assert.equal(result, receipt);
  assert.deepEqual(order, ["token", "server-committed", "apply"]);
});

test("preserves the draft and never applies local state after transport failure", async () => {
  let applied = false, preserved = false;
  await assert.rejects(() => commitEmployeeCashSale({
    enabled: true, online: true, sale,
    getIdToken: async () => "firebase-token",
    sendSale: async () => { throw new Error("offline"); },
    applyCommittedReceipt: async () => { applied = true; },
    preserveDraft: async draft => { assert.equal(draft.idempotencyKey, sale.idempotencyKey); preserved = true; }
  }), error => error.code === "server_commit_unavailable");
  assert.equal(applied, false);
  assert.equal(preserved, true);
});

test("rejects a non-committed or mismatched receipt without local mutation", async () => {
  for (const result of [
    { ok: true, idempotencyKey: sale.idempotencyKey, receipt: { ...receipt, status: "validated" } },
    { ok: true, idempotencyKey: "different_key", receipt },
    { ok: true, idempotencyKey: sale.idempotencyKey, receipt: { ...receipt, operationId: "different_key" } }
  ]) {
    let applied = false;
    await assert.rejects(() => commitEmployeeCashSale({
      enabled: true, online: true, sale,
      getIdToken: async () => "firebase-token",
      sendSale: async () => result,
      applyCommittedReceipt: async () => { applied = true; }
    }), error => error.code === "invalid_server_acknowledgement");
    assert.equal(applied, false);
  }
});

test("blocks disabled, offline, and unauthenticated employee writes", async () => {
  const common = {
    sale,
    getIdToken: async () => "firebase-token",
    sendSale: async () => ({ ok: true, idempotencyKey: sale.idempotencyKey, receipt }),
    applyCommittedReceipt: async () => {}
  };
  await assert.rejects(() => commitEmployeeCashSale({ ...common, enabled: false, online: true }), /employee_gateway_disabled/);
  await assert.rejects(() => commitEmployeeCashSale({ ...common, enabled: true, online: false }), /internet_connection_required/);
  await assert.rejects(() => commitEmployeeCashSale({ ...common, enabled: true, online: true, getIdToken: async () => "" }), /employee_auth_required/);
});

test("deep-freezes a detached request and preserves the primary error if draft storage fails", async () => {
  const mutableSale = { ...sale, lines: [{ ...sale.lines[0] }] };
  let sent;
  await assert.rejects(() => commitEmployeeCashSale({
    enabled: true, online: true, sale: mutableSale,
    getIdToken: async () => "firebase-token",
    sendSale: async ({ sale: request }) => { sent = request; throw new Error("transport"); },
    applyCommittedReceipt: async () => { throw new Error("must_not_apply"); },
    preserveDraft: async () => { throw new Error("storage_full"); }
  }), error => error.code === "server_commit_unavailable");
  assert.notEqual(sent, mutableSale);
  assert.equal(Object.isFrozen(sent.lines), true);
  assert.equal(Object.isFrozen(sent.lines[0]), true);
  mutableSale.lines[0].quantity = 999;
  assert.equal(sent.lines[0].quantity, 2);
});


test("preserves a committed sale and receipt when local application fails", async () => {
  let preserved;
  await assert.rejects(() => commitEmployeeCashSale({
    enabled: true, online: true, sale,
    getIdToken: async () => "firebase-token",
    sendSale: async () => ({ ok: true, idempotencyKey: sale.idempotencyKey, receipt }),
    applyCommittedReceipt: async () => { throw new Error("local_storage_failed"); },
    preserveDraft: async (draft, cause) => { preserved = { draft, cause }; }
  }), error => error.code === "local_apply_failed" && error.status === 503);
  assert.equal(preserved.draft.idempotencyKey, sale.idempotencyKey);
  assert.equal(preserved.cause.code, "local_apply_failed");
  assert.equal(preserved.cause.committedReceipt, receipt);
});
