import test from "node:test";
import assert from "node:assert/strict";
import { createEmployeeGatewayHandler } from "../src/http-handler.mjs";

// HTTP route tests inject both identity lookup and service-token exchange; no real secrets are used.
const env = {
  APP_ORIGIN: "https://khushfa.example",
  FIREBASE_PROJECT_ID: "khushfa-test",
  OWNER_UID: "configured-owner",
  WORKSPACE_ID: "configured-workspace"
};
function req({ method = "POST", path = "/api/employee/sales", origin = env.APP_ORIGIN, token = "id-token", body = { sale: { idempotencyKey: "op_12345678" } } } = {}) {
  return new Request("https://worker.example" + path, {
    method,
    headers: {
      Origin: origin,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: method === "POST" ? JSON.stringify(body) : undefined
  });
}
function setup(overrides = {}) {
  const calls = [];
  const handler = createEmployeeGatewayHandler({
    lookupIdentity: async token => { calls.push(["auth", token]); return { uid: "employee-from-token" }; },
    createDb: options => { calls.push(["db", options]); return { trusted: true }; },
    getServiceToken: async () => { calls.push(["service-token"]); return "google-access-token"; },
    createSale: async args => { calls.push(["sale", args]); return { status: "committed", saleId: "emp_op_1", total: 123 }; },
    createManagerOperation: async args => { calls.push(["manager", args]); return { status: "committed", revision: 5 }; },
    getManagerState: async args => { calls.push(["manager-state", args]); return { enabled: true, onlineOnly: true, stockRevision: 7, nextInvoiceNumber: 23 }; },
    now: () => 123456,
    ...overrides
  });
  return { handler, calls };
}

test("employee route derives identity and owner/workspace only from verified server context", async () => {
  const { handler, calls } = setup();
  const response = await handler(req(), env);
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.equal(calls[0][0], "auth");
  const saleCall = calls.find(row => row[0] === "sale");
  assert.equal(saleCall[1].actorUid, "employee-from-token");
  assert.equal(saleCall[1].ownerUid, "configured-owner");
  assert.equal(saleCall[1].workspaceId, "configured-workspace");
  assert.equal(saleCall[1].now, 123456);
});

test("request cannot spoof actor, owner, or workspace", async () => {
  const { handler, calls } = setup();
  const response = await handler(req({ body: {
    actorUid: "attacker", ownerUid: "attacker", workspaceId: "attacker",
    sale: { idempotencyKey: "op_12345678" }
  } }), env);
  assert.equal(response.status, 201);
  const args = calls.find(row => row[0] === "sale")[1];
  assert.equal(args.actorUid, "employee-from-token");
  assert.equal(args.ownerUid, "configured-owner");
  assert.equal(args.workspaceId, "configured-workspace");
});

test("rejects missing bearer token and disallowed origins", async () => {
  const missing = setup();
  assert.equal((await missing.handler(req({ token: null }), env)).status, 401);
  assert.deepEqual(missing.calls, []);
  const origin = setup();
  assert.equal((await origin.handler(req({ origin: "https://evil.example" }), env)).status, 403);
  assert.deepEqual(origin.calls, []);
});

test("rejects wrong route, method, invalid JSON and missing sale", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(req({ path: "/wrong" }), env)).status, 404);
  assert.equal((await handler(req({ method: "GET" }), env)).status, 405);
  const badJson = new Request("https://worker.example/api/employee/sales", { method: "POST", headers: { Origin: env.APP_ORIGIN, Authorization: "Bearer x" }, body: "{" });
  assert.equal((await handler(badJson, env)).status, 400);
  assert.equal((await handler(req({ body: {} }), env)).status, 400);
  assert.equal(calls.length, 0);
});

test("returns only a generic safe error and never leaks exception messages", async () => {
  const { handler } = setup({ createSale: async () => { throw Object.assign(new Error("private buy price=987"), { code: "insufficient_stock", status: 409 }); } });
  const response = await handler(req(), env);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { ok: false, error: "insufficient_stock" });
});

test("fails closed when server configuration is incomplete", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(req(), { ...env, OWNER_UID: "" })).status, 503);
  assert.deepEqual(calls, []);
});

test("employee saved-sale price edit route passes only verified actor and configured workspace", async () => {
  const { handler, calls } = setup({ editSalePrices: async args => {
    calls.push(["price-edit", args]);
    return { status: "committed", saleId: args.saleId, changedLineCount: args.edits.length };
  } });
  const response = await handler(req({
    path: "/api/employee/sale-price-edits",
    body: { operationId: "price_edit_123", saleId: "sale_123", edits: [{ lineIndex: 0, newPrice: 1800 }],
      actorUid: "spoofed", ownerUid: "spoofed", workspaceId: "spoofed", cost: 0, profit: 999 }
  }), env);
  assert.equal(response.status, 200);
  const call = calls.find(row => row[0] === "price-edit")[1];
  assert.equal(call.actorUid, "employee-from-token");
  assert.equal(call.ownerUid, "configured-owner");
  assert.equal(call.workspaceId, "configured-workspace");
  assert.equal(call.saleId, "sale_123");
  assert.deepEqual(call.edits, [{ lineIndex: 0, newPrice: 1800 }]);
  assert.equal(call.now, 123456);
  assert.equal(calls.some(row => row[0] === "manager"), false);
});

test("manager route uses verified identity and sends only server-configured owner", async () => {
  const { handler, calls } = setup();
  const response = await handler(req({
    path: "/api/manager/operations",
    body: { operationId: "manager_op_123", operationType: "stock.movement", expectedRevision: 4,
      changes: [{ collection: "mov", id: "move_123", record: { id: "move_123", mid: "m1", rid: "r1", t: "in", q: "1" } }],
      ownerUid: "spoofed-owner", actorUid: "spoofed-actor"
    }
  }), env);
  assert.equal(response.status, 200);
  const call = calls.find(row => row[0] === "manager")[1];
  assert.equal(call.actorUid, "employee-from-token");
  assert.equal(call.ownerUid, "configured-owner");
  assert.equal(call.operationId, "manager_op_123");
  assert.equal(call.expectedRevision, 4);
  assert.equal(call.operationType, "stock.movement");
});

test("manager route rejects an employee identity in the owner-only transaction layer", async () => {
  const { handler } = setup({ createManagerOperation: async args => {
    assert.equal(args.actorUid, "employee-from-token");
    throw Object.assign(new Error("owner required"), { code: "manager_owner_required", status: 403 });
  } });
  const response = await handler(req({
    path: "/api/manager/operations",
    body: { operationId: "manager_op_123", operationType: "stock.movement", expectedRevision: 4, changes: [] }
  }), env);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { ok: false, error: "manager_owner_required" });
});

test("employee catalog is GET-only, authenticated and returns the read-only projection", async () => {
  const { handler, calls } = setup({ readCatalog: async args => {
    calls.push(["catalog", args]);
    return { stockRevision: 7, items: [{ id: "m1", name: "Fabric A", ws: "4", rt: "5", quantity: 12, rolls: [] }] };
  } });
  const response = await handler(req({ method: "GET", path: "/api/employee/catalog" }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.catalog.items[0].name, "Fabric A");
  const args = calls.find(row => row[0] === "catalog")[1];
  assert.equal(args.actorUid, "employee-from-token");
  assert.equal(args.ownerUid, "configured-owner");
  assert.equal(args.workspaceId, "configured-workspace");
  assert.equal((await handler(req({ method: "POST", path: "/api/employee/catalog" }), env)).status, 405);
});


test("owner employee endpoint derives the owner identity and never accepts a client role", async () => {
  const { handler, calls } = setup({ updateEmployeeMembership: async args => {
    calls.push(["membership", args]);
    return { uid: args.employeeUid, role: "employee", active: args.active };
  } });
  const response = await handler(req({
    path: "/api/manager/employees",
    body: { employeeUid: "new_employee_123", active: true, role: "owner", ownerUid: "spoofed" }
  }), env);
  assert.equal(response.status, 200);
  const call = calls.find(row => row[0] === "membership")[1];
  assert.equal(call.actorUid, "employee-from-token");
  assert.equal(call.ownerUid, "configured-owner");
  assert.equal(call.workspaceId, "configured-workspace");
  assert.equal(call.employeeUid, "new_employee_123");
  assert.equal(call.active, true);
  assert.equal(call.now, 123456);
  assert.deepEqual((await response.json()).employee, { uid: "new_employee_123", role: "employee", active: true });
});

test("employee identity cannot administer memberships through the owner endpoint", async () => {
  const { handler } = setup({ updateEmployeeMembership: async () => {
    throw Object.assign(new Error("owner required"), { code: "manager_owner_required", status: 403 });
  } });
  const response = await handler(req({
    path: "/api/manager/employees",
    body: { employeeUid: "another_employee", active: false }
  }), env);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { ok: false, error: "manager_owner_required" });
});

test("manager state route returns the authoritative owner revision and is read-only", async () => {
  const { handler, calls } = setup();
  const response = await handler(req({ method: "GET", path: "/api/manager/state" }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual((await response.json()).state, {
    enabled: true, onlineOnly: true, stockRevision: 7, nextInvoiceNumber: 23
  });
  const args = calls.find(row => row[0] === "manager-state")[1];
  assert.equal(args.actorUid, "employee-from-token");
  assert.equal(args.ownerUid, "configured-owner");
  assert.equal((await handler(req({ method: "POST", path: "/api/manager/state", body: {} }), env)).status, 405);
});

test("manager state route fails closed for non-owner identity", async () => {
  const { handler } = setup({ getManagerState: async () => {
    throw Object.assign(new Error("owner required"), { code: "manager_owner_required", status: 403 });
  } });
  const response = await handler(req({ method: "GET", path: "/api/manager/state" }), env);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { ok: false, error: "manager_owner_required" });
});
