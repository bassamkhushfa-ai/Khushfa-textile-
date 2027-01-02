import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare/src/index.mjs";

const origin = "https://khushfa-textile.web.app";
const request = (path, method = "GET", body) => new Request("https://khushfa-worker.invalid" + path, {
  method,
  headers: {
    Origin: origin,
    ...(body === undefined ? {} : { "content-type": "application/json" })
  },
  ...(body === undefined ? {} : { body: JSON.stringify(body) })
});

test("health reports whether Turnstile verification is configured", async () => {
  const response = await worker.fetch(new Request("https://worker.invalid/health"), {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ready, false);
});

test("verification fails closed when the secret is not configured", async () => {
  const response = await worker.fetch(request("/v1/turnstile/verify", "POST", { token: "test-token" }), {});
  assert.equal(response.status, 503);
});

test("verification rejects requests from other origins", async () => {
  const req = new Request("https://worker.invalid/v1/turnstile/verify", {
    method: "POST",
    headers: { Origin: "https://evil.example", "content-type": "application/json" },
    body: JSON.stringify({ token: "test-token" })
  });
  const response = await worker.fetch(req, { TURNSTILE_SECRET_KEY: "test-secret" });
  assert.equal(response.status, 403);
});

test("verification accepts only a successful Siteverify result for the store hostname", async () => {
  const originalFetch = globalThis.fetch;
  let sentBody = "";
  globalThis.fetch = async (_url, options) => {
    sentBody = options.body;
    return new Response(JSON.stringify({ success: true, hostname: "khushfa-textile.web.app" }), { status: 200 });
  };
  try {
    const response = await worker.fetch(request("/v1/turnstile/verify", "POST", { token: "valid-token" }), {
      TURNSTILE_SECRET_KEY: "test-secret"
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true });
    assert.equal(new URLSearchParams(sentBody).get("secret"), "test-secret");
    assert.equal(new URLSearchParams(sentBody).get("response"), "valid-token");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verification rejects unsuccessful or wrong-hostname Siteverify results", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: true,
    hostname: "attacker.example"
  }), { status: 200 });
  try {
    const response = await worker.fetch(request("/v1/turnstile/verify", "POST", { token: "wrong-host-token" }), {
      TURNSTILE_SECRET_KEY: "test-secret"
    });
    assert.equal(response.status, 403);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("sale endpoint remains disabled until its trusted backend is implemented", async () => {
  const response = await worker.fetch(request("/v1/stores/store-a/sales", "POST", {}), {});
  assert.equal(response.status, 503);
});
