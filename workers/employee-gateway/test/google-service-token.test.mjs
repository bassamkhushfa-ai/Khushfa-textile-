import test from "node:test";
import assert from "node:assert/strict";
import { createGoogleServiceAccessToken } from "../src/google-service-token.mjs";

test("uses the Cloud Run metadata server and returns its short-lived access token", async () => {
  let request;
  const token = await createGoogleServiceAccessToken({}, async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ access_token: "short-lived-token", expires_in: 3600 }), { status: 200 });
  });
  assert.equal(token, "short-lived-token");
  assert.equal(request.url, "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token");
  assert.equal(request.options.headers["Metadata-Flavor"], "Google");
});

test("uses emulator credentials without calling metadata", async () => {
  let called = false;
  const token = await createGoogleServiceAccessToken({ FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" }, async () => {
    called = true;
    throw new Error("must not call metadata");
  });
  assert.equal(token, "owner");
  assert.equal(called, false);
});

test("fails closed when metadata credentials are unavailable", async () => {
  await assert.rejects(
    createGoogleServiceAccessToken({}, async () => new Response("{}", { status: 403 })),
    error => error.code === "service_auth_failed"
  );
});
