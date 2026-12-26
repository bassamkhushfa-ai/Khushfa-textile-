import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

test("Cloud Run entrypoint starts and exposes a non-sensitive health check", async () => {
  const port = 18000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ["src/server.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, PORT: String(port), APP_ORIGIN: "https://khushfa.example", FIREBASE_PROJECT_ID: "khushfa-test", OWNER_UID: "configured-owner", WORKSPACE_ID: "configured-workspace" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk.toString(); });
  try {
    let response;
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        response = await fetch("http://127.0.0.1:" + port + "/healthz");
        break;
      } catch {
        await delay(100);
      }
    }
    assert.ok(response, "server did not start");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    const route = await fetch("http://127.0.0.1:" + port + "/api/employee/catalog", { headers: { Origin: "https://khushfa.example" } });
    assert.equal(route.status, 401, "configured gateway should reject missing bearer token before calling Firebase");
    assert.deepEqual(await route.json(), { ok: false, error: "unauthorized" });
    assert.match(output, /listening on port/);
  } finally {
    child.kill("SIGTERM");
  }
});
