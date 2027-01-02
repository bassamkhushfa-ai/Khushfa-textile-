import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare/src/index.mjs";

const request = (path, method = "GET") =>
  new Request("https://khushfa-worker.invalid" + path, { method });

test("bootstrap health is explicit and reports not ready", async () => {
  const response = await worker.fetch(request("/health"), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    service: "khushfa-employee-sale-bootstrap",
    status: "bootstrap-only",
    ready: false
  });
});

test("sale endpoint fails closed while no trusted backend is configured", async () => {
  const response = await worker.fetch(request("/v1/stores/store-a/sales", "POST"), {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: "employee_sale_service_not_configured"
  });
});

test("unknown paths do not expose implementation details", async () => {
  const response = await worker.fetch(request("/admin"), {});
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found" });
});
