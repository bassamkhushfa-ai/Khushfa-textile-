import test from "node:test";
import assert from "node:assert/strict";
import { createManagerGatewaySender, createManagerStateFetcher } from "../src/gateway-client.mjs";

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
        receipt: { operationId: "manager_op_12345678", revision: 12, status: "committed" }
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
    receipt: { operationId: "manager_op_12345678", revision: 12, status: "committed" }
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


import { createEmployeeGatewaySender } from "../src/gateway-client.mjs";

test("employee sender posts a cash sale and accepts only its committed receipt", async () => {
  let sent;
  const sale = { idempotencyKey: "employee_sale_123456", kind: "cash", lines: [{ mid: "m1", rid: "r1", q: "2", p: "10" }] };
  const send = createEmployeeGatewaySender({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async (url, init) => {
      sent = { url, init, body: JSON.parse(init.body) };
      return response(201, {
        ok: true,
        idempotencyKey: sale.idempotencyKey,
        receipt: { status: "committed", saleId: "sale_1", invoiceNumber: 14 }
      });
    }
  });
  const result = await send({ token: "firebase-id-token", sale });
  assert.equal(sent.url, "https://khushfa-worker.example.workers.dev/api/employee/sales");
  assert.equal(sent.init.method, "POST");
  assert.equal(sent.init.credentials, "omit");
  assert.equal(sent.init.redirect, "error");
  assert.equal(sent.init.headers.authorization, "Bearer firebase-id-token");
  assert.deepEqual(sent.body, { sale });
  assert.deepEqual(result, {
    ok: true,
    idempotencyKey: sale.idempotencyKey,
    receipt: { status: "committed", saleId: "sale_1", invoiceNumber: 14 }
  });
});

test("employee sender rejects a mismatched or uncommitted receipt", async () => {
  const sale = { idempotencyKey: "employee_sale_123456", kind: "cash", lines: [] };
  const send = createEmployeeGatewaySender({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(201, {
      ok: true, idempotencyKey: "other_operation",
      receipt: { status: "committed" }
    })
  });
  await assert.rejects(() => send({ token: "token", sale }), {
    code: "gateway_sale_rejected", status: 502
  });
});

test("employee sender fails closed on transport and invalid input", async () => {
  const send = createEmployeeGatewaySender({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => { throw new Error("offline"); }
  });
  await assert.rejects(() => send({ token: "token", sale: { idempotencyKey: "employee_sale_123456" } }), {
    code: "gateway_transport_unavailable", status: 503
  });
  await assert.rejects(() => send({ token: "", sale: { idempotencyKey: "employee_sale_123456" } }), {
    code: "employee_auth_required", status: 401
  });
  await assert.rejects(() => send({ token: "token", sale: {} }), {
    code: "invalid_idempotency_key", status: 400
  });
});


import { createEmployeeCatalogFetcher } from "../src/gateway-client.mjs";

test("employee catalog fetcher reads only the employee catalog route and projects safe fields", async () => {
  let sent;
  const fetchCatalog = createEmployeeCatalogFetcher({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async (url, init) => {
      sent = { url, init };
      return response(200, {
        ok: true,
        catalog: {
          stockRevision: 7,
          items: [{
            id: "material_1", name: "بالمن", num: "1",
            ws: "12", rt: "15", quantity: 18,
            rolls: [{ rollId: "roll_1", warehouse: "2", name: "رول 1", quantity: 18 }]
          }]
        }
      });
    }
  });
  const result = await fetchCatalog({ token: "firebase-id-token" });
  assert.equal(sent.url, "https://khushfa-worker.example.workers.dev/api/employee/catalog");
  assert.equal(sent.init.method, "GET");
  assert.equal(sent.init.credentials, "omit");
  assert.equal(sent.init.redirect, "error");
  assert.equal(sent.init.cache, "no-store");
  assert.equal(sent.init.headers.authorization, "Bearer firebase-id-token");
  assert.deepEqual(result, {
    stockRevision: 7,
    items: [{
      id: "material_1", name: "بالمن", num: "1",
      ws: "12", rt: "15", quantity: 18,
      rolls: [{ rollId: "roll_1", warehouse: "2", name: "رول 1", quantity: 18 }]
    }]
  });
});

test("employee catalog fetcher rejects malformed, unauthorized and unavailable catalogs", async () => {
  const projected = createEmployeeCatalogFetcher({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(200, {
      ok: true,
      catalog: { stockRevision: 1, items: [{ id: "x", name: "X", quantity: 2, rolls: [], buy: "secret" }] }
    })
  });
  const safe = await projected({ token: "token" });
  assert.equal(Object.hasOwn(safe.items[0], "buy"), false);
  assert.equal(safe.items[0].id, "x");

  const malformed = createEmployeeCatalogFetcher({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(200, {
      ok: true,
      catalog: { stockRevision: 1, items: [{ id: 7, name: "X", quantity: 2, rolls: [] }] }
    })
  });
  await assert.rejects(() => malformed({ token: "token" }), {
    code: "gateway_catalog_invalid", status: 502
  });

  const denied = createEmployeeCatalogFetcher({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(403, { ok: false, error: "employee_inactive" })
  });
  await assert.rejects(() => denied({ token: "token" }), {
    code: "employee_inactive", status: 403
  });

  const offline = createEmployeeCatalogFetcher({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => { throw new Error("offline"); }
  });
  await assert.rejects(() => offline({ token: "token" }), {
    code: "gateway_transport_unavailable", status: 503
  });
  await assert.rejects(() => offline({ token: "" }), {
    code: "employee_auth_required", status: 401
  });
});

test("manager sender rejects a matching request with an uncommitted or foreign receipt", async () => {
  for (const receipt of [
    { operationId: "manager_op_12345678", status: "pending" },
    { operationId: "different_operation_123", status: "committed" }
  ]) {
    const send = createManagerGatewaySender({
      endpoint: "https://khushfa-worker.example.workers.dev",
      fetchImpl: async () => response(200, {
        ok: true, operationId: "manager_op_12345678", receipt
      })
    });
    await assert.rejects(() => send({
      token: "token",
      request: {
        idempotencyKey: "manager_op_12345678",
        operation: "stock.movement",
        payload: { expectedRevision: 11, changes: [{ collection: "mov", id: "move_1", record: { q: 2 } }] }
      }
    }), { code: "gateway_operation_rejected", status: 502 });
  }
});


test("manager state fetcher reads the owner bootstrap route and allowlists state fields", async () => {
  let sent;
  const fetchState = createManagerStateFetcher({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async (url, init) => {
      sent = { url, init };
      return response(200, {
        ok: true,
        state: {
          enabled: true, onlineOnly: true, stockRevision: 19,
          nextInvoiceNumber: 52, lastSuccessfulSyncAt: 123,
          ownerDeviceOnline: true, pendingWrites: 0, privateValue: "ignored"
        }
      });
    }
  });
  const result = await fetchState({ token: "firebase-id-token" });
  assert.equal(sent.url, "https://khushfa-worker.example.workers.dev/api/manager/state");
  assert.equal(sent.init.method, "GET");
  assert.equal(sent.init.credentials, "omit");
  assert.equal(sent.init.redirect, "error");
  assert.equal(sent.init.cache, "no-store");
  assert.equal(sent.init.headers.authorization, "Bearer firebase-id-token");
  assert.deepEqual(result, {
    enabled: true, onlineOnly: true, stockRevision: 19, nextInvoiceNumber: 52
  });
});

test("manager state fetcher fails closed for invalid state, authorization and transport", async () => {
  const malformed = createManagerStateFetcher({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(200, {
      ok: true,
      state: { enabled: true, onlineOnly: true, stockRevision: -1, nextInvoiceNumber: 2 }
    })
  });
  await assert.rejects(() => malformed({ token: "token" }), {
    code: "gateway_manager_state_invalid", status: 502
  });

  const denied = createManagerStateFetcher({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(403, { ok: false, error: "manager_owner_required" })
  });
  await assert.rejects(() => denied({ token: "token" }), {
    code: "manager_owner_required", status: 403
  });

  const offline = createManagerStateFetcher({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => { throw new Error("offline"); }
  });
  await assert.rejects(() => offline({ token: "token" }), {
    code: "gateway_transport_unavailable", status: 503
  });
  await assert.rejects(() => offline({ token: "" }), {
    code: "manager_auth_required", status: 401
  });
});



import { createEmployeeSalePriceEditor } from "../src/gateway-client.mjs";

test("employee price editor sends only line index and new unit price and accepts committed receipt", async () => {
  let sent;
  const edit = createEmployeeSalePriceEditor({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async (url, init) => {
      sent = { url, init, body: JSON.parse(init.body) };
      return response(200, {
        ok: true,
        operationId: "price_edit_12345678",
        receipt: {
          operationId: "price_edit_12345678", saleId: "sale_123",
          revision: 8, changedLineCount: 1, status: "committed"
        }
      });
    }
  });
  const result = await edit({
    token: "firebase-id-token",
    operationId: "price_edit_12345678",
    saleId: "sale_123",
    edits: [{ lineIndex: 1, newPrice: "17.50", quantity: 900, cost: 0, profit: 999 }]
  });
  assert.equal(sent.url, "https://khushfa-worker.example.workers.dev/api/employee/sale-price-edits");
  assert.equal(sent.init.method, "POST");
  assert.equal(sent.init.credentials, "omit");
  assert.equal(sent.init.redirect, "error");
  assert.equal(sent.init.headers.authorization, "Bearer firebase-id-token");
  assert.deepEqual(sent.body, {
    operationId: "price_edit_12345678",
    saleId: "sale_123",
    edits: [{ lineIndex: 1, newPrice: 17.5 }]
  });
  assert.deepEqual(result, {
    ok: true,
    operationId: "price_edit_12345678",
    receipt: {
      operationId: "price_edit_12345678", saleId: "sale_123",
      revision: 8, changedLineCount: 1, status: "committed"
    }
  });
});

test("employee price editor rejects malformed edits and never acknowledges an uncommitted response", async () => {
  const edit = createEmployeeSalePriceEditor({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => response(200, {
      ok: true,
      operationId: "price_edit_12345678",
      receipt: { operationId: "price_edit_12345678", status: "pending" }
    })
  });
  const base = {
    token: "token", operationId: "price_edit_12345678",
    saleId: "sale_123", edits: [{ lineIndex: 0, newPrice: 12 }]
  };
  await assert.rejects(() => edit({ ...base, edits: [{ lineIndex: -1, newPrice: 12 }] }), {
    code: "invalid_price_edit", status: 400
  });
  await assert.rejects(() => edit({ ...base, edits: [{ lineIndex: 0, newPrice: 0 }] }), {
    code: "invalid_unit_price", status: 400
  });
  await assert.rejects(() => edit({ ...base, edits: [{ lineIndex: 0, newPrice: 12 }, { lineIndex: 0, newPrice: 13 }] }), {
    code: "duplicate_price_edit", status: 400
  });
  await assert.rejects(() => edit(base), {
    code: "gateway_price_edit_rejected", status: 502
  });
});

test("employee price editor fails closed on authorization and transport errors", async () => {
  const offline = createEmployeeSalePriceEditor({
    endpoint: "https://khushfa-worker.example.workers.dev",
    fetchImpl: async () => { throw new Error("offline"); }
  });
  const request = {
    token: "token", operationId: "price_edit_12345678",
    saleId: "sale_123", edits: [{ lineIndex: 0, newPrice: 12 }]
  };
  await assert.rejects(() => offline({ ...request, token: "" }), {
    code: "employee_auth_required", status: 401
  });
  await assert.rejects(() => offline(request), {
    code: "gateway_transport_unavailable", status: 503
  });
});
