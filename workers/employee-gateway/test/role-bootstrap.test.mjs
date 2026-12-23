import test from "node:test";
import assert from "node:assert/strict";
import { resolveAuthenticatedRole } from "../src/role-bootstrap.mjs";

function response(status, body) {
  return { status, ok: status >= 200 && status < 300, async json() { return body; } };
}
function user(uid = "user_123") {
  return { uid, async getIdToken() { return "firebase-token"; } };
}
const endpoint = "https://gateway.example";

test("resolves owner only from the successful owner-only manager bootstrap", async () => {
  const calls = [];
  const result = await resolveAuthenticatedRole({
    user: user("owner_123"), endpoint,
    async fetchImpl(url, init) {
      calls.push({ url, init });
      return response(200, { ok: true, state: { stockRevision: 4, nextInvoiceNumber: 8 } });
    }
  });
  assert.equal(result.role, "owner");
  assert.equal(result.uid, "owner_123");
  assert.deepEqual(result.state, { stockRevision: 4, nextInvoiceNumber: 8 });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/manager\/state$/);
  assert.equal(calls[0].init.headers.authorization, "Bearer firebase-token");
});

test("resolves employee only after explicit owner-role denial and safe catalog success", async () => {
  const calls = [];
  const catalog = { stockRevision: 5, items: [{ id: "m1", name: "Fabric", quantity: 12, rolls: [] }] };
  const result = await resolveAuthenticatedRole({
    user: user("employee_123"), endpoint,
    async fetchImpl(url) {
      calls.push(url);
      if (url.endsWith("/api/manager/state")) return response(403, { ok: false, error: "manager_owner_required" });
      return response(200, { ok: true, catalog });
    }
  });
  assert.equal(result.role, "employee");
  assert.equal(result.uid, "employee_123");
  assert.deepEqual(result.catalog, catalog);
  assert.equal(calls.length, 2);
  assert.match(calls[1], /\/api\/employee\/catalog$/);
});

test("does not downgrade to employee when manager bootstrap has a server or network failure", async () => {
  let calls = 0;
  await assert.rejects(() => resolveAuthenticatedRole({
    user: user(), endpoint,
    async fetchImpl() { calls++; return response(503, { ok: false, error: "employee_gateway_not_initialized" }); }
  }), { code: "employee_gateway_not_initialized", status: 503 });
  assert.equal(calls, 1);
  await assert.rejects(() => resolveAuthenticatedRole({
    user: user(), endpoint,
    async fetchImpl() { calls++; throw new Error("offline"); }
  }), { code: "gateway_transport_unavailable", status: 503 });
  assert.equal(calls, 2);
});

test("does not accept an invalid employee catalog or an inactive membership", async () => {
  await assert.rejects(() => resolveAuthenticatedRole({
    user: user(), endpoint,
    async fetchImpl(url) {
      return url.endsWith("/api/manager/state")
        ? response(403, { error: "manager_owner_required" })
        : response(403, { error: "employee_inactive" });
    }
  }), { code: "employee_inactive", status: 403 });
  await assert.rejects(() => resolveAuthenticatedRole({
    user: user(), endpoint,
    async fetchImpl(url) {
      return url.endsWith("/api/manager/state")
        ? response(403, { error: "manager_owner_required" })
        : response(200, { ok: true, catalog: { stockRevision: "4", items: [] } });
    }
  }), { code: "employee_bootstrap_rejected", status: 502 });
});

test("requires Firebase identity and a secure Worker endpoint", async () => {
  await assert.rejects(() => resolveAuthenticatedRole({ user: null, endpoint }), { code: "firebase_auth_required" });
  await assert.rejects(() => resolveAuthenticatedRole({ user: user(), endpoint: "http://gateway.example" }), { code: "gateway_endpoint_must_use_https" });
});
