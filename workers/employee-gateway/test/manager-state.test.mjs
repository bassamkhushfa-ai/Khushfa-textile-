import test from "node:test";
import assert from "node:assert/strict";
import { readManagerState } from "../src/manager-state.mjs";

const owner = "owner_123456";

function fakeDb(data) {
  const reads = [];
  return {
    reads,
    async runTransaction(work) {
      return work({
        async get(path) {
          reads.push(path);
          return data ? { exists: true, data } : { exists: false };
        }
      });
    }
  };
}

test("owner bootstrap returns only authoritative revision and invoice counter", async () => {
  const db = fakeDb({
    employeeGatewayEnabled: true, onlineOnly: true,
    stockRevision: 17, nextInvoiceNumber: 42,
    lastSuccessfulSyncAt: 123, pendingWrites: 9, secret: "not-returned"
  });
  const result = await readManagerState({ db, ownerUid: owner, actorUid: owner });
  assert.deepEqual(result, {
    enabled: true, onlineOnly: true, stockRevision: 17, nextInvoiceNumber: 42
  });
  assert.deepEqual(db.reads, ["users/" + owner + "/employeeGateway/settings"]);
});

test("manager bootstrap fails closed when the shared invoice counter is missing", async () => {
  await assert.rejects(() => readManagerState({
    db: fakeDb({ stockRevision: 3, nextInvoiceNumber: 0 }), ownerUid: owner, actorUid: owner
  }), { code: "invoice_counter_missing", status: 503 });
  await assert.rejects(() => readManagerState({
    db: fakeDb({ stockRevision: 3 }), ownerUid: owner, actorUid: owner
  }), { code: "invoice_counter_missing", status: 503 });
});

test("manager bootstrap rejects non-owner identities", async () => {
  const db = fakeDb({ stockRevision: 1 });
  await assert.rejects(() => readManagerState({
    db, ownerUid: owner, actorUid: "employee_123456"
  }), { code: "manager_owner_required", status: 403 });
  assert.equal(db.reads.length, 0);
});

test("manager bootstrap fails closed when settings or revision are missing", async () => {
  await assert.rejects(() => readManagerState({
    db: fakeDb(null), ownerUid: owner, actorUid: owner
  }), { code: "employee_gateway_not_initialized", status: 503 });
  await assert.rejects(() => readManagerState({
    db: fakeDb({ stockRevision: "not-a-number" }), ownerUid: owner, actorUid: owner
  }), { code: "stock_revision_missing", status: 503 });
});


test("manager bootstrap rejects string, fractional, and unsafe transaction counters", async () => {
  const invalidSettings = [
    { stockRevision: "17", nextInvoiceNumber: 42, expected: "stock_revision_missing" },
    { stockRevision: 17, nextInvoiceNumber: "42", expected: "invoice_counter_missing" },
    { stockRevision: 17.5, nextInvoiceNumber: 42, expected: "stock_revision_missing" },
    { stockRevision: 17, nextInvoiceNumber: Number.MAX_SAFE_INTEGER + 1, expected: "invoice_counter_missing" }
  ];
  for (const settings of invalidSettings) {
    await assert.rejects(() => readManagerState({
      db: fakeDb(settings), ownerUid: owner, actorUid: owner
    }), { code: settings.expected, status: 503 });
  }
});
