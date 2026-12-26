"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAuthBootstrap } = require("../src/auth-bootstrap.cjs");

function harness(discoverWorkspace) {
  let authCallback;
  const starts = [];
  const stops = [];
  const states = [];
  const gate = createAuthBootstrap({
    subscribeAuth(callback) {
      authCallback = callback;
      return () => { authCallback = null; };
    },
    discoverWorkspace,
    startApp: async session => { starts.push(session); },
    stopApp: () => { stops.push(true); },
    onState: state => states.push(state)
  });
  gate.start();
  return {
    auth: user => authCallback(user),
    starts, stops, states, gate
  };
}

const activeOwner = uid => ({
  status: "active", uid, workspaceId: uid, role: "owner", active: true
});

test("starts the app only after a valid active owner session is discovered", async () => {
  const h = harness(async uid => activeOwner(uid));
  h.auth({ uid: "owner-1" });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.starts, [{ uid: "owner-1", workspaceId: "owner-1", role: "owner" }]);
  assert.equal(h.states.at(-1).status, "authorized");
  assert.equal(Object.isFrozen(h.starts[0]), true);
});

test("employee session uses only the trusted workspace returned by discovery", async () => {
  const h = harness(async uid => ({
    status: "active", uid, workspaceId: "owner-9", role: "employee", active: true
  }));
  h.auth({ uid: "staff-2" });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.starts, [{ uid: "staff-2", workspaceId: "owner-9", role: "employee" }]);
});

test("missing, inactive, malformed, or mismatched resolution never starts app", async () => {
  const invalid = [
    null,
    { status: "missing-workspace-link", uid: "staff", active: false },
    { status: "active", uid: "staff", workspaceId: "owner", role: "employee", active: false },
    { status: "active", uid: "other", workspaceId: "owner", role: "employee", active: true },
    { status: "active", uid: "staff", workspaceId: "owner/other", role: "employee", active: true },
    { status: "active", uid: "staff", workspaceId: "owner", role: "admin", active: true }
  ];
  for (const result of invalid) {
    const h = harness(async () => result);
    h.auth({ uid: "staff" });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.starts.length, 0);
    assert.equal(h.states.at(-1).status, "blocked");
  }
});

test("signed out state stops any previous session and does not discover a workspace", async () => {
  let reads = 0;
  const h = harness(async uid => { reads++; return activeOwner(uid); });
  h.auth({ uid: "owner-1" });
  await new Promise(resolve => setImmediate(resolve));
  h.auth(null);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1);
  assert.equal(h.states.at(-1).status, "signed-out");
  assert.ok(h.stops.length >= 2);
});

test("a late resolution for an old account cannot start after account switching", async () => {
  let releaseOld;
  const oldResolution = new Promise(resolve => { releaseOld = resolve; });
  const h = harness(uid => uid === "old" ? oldResolution : Promise.resolve(activeOwner(uid)));
  h.auth({ uid: "old" });
  h.auth({ uid: "new" });
  await new Promise(resolve => setImmediate(resolve));
  releaseOld(activeOwner("old"));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.starts, [{ uid: "new", workspaceId: "new", role: "owner" }]);
});

test("discovery errors fail closed", async () => {
  const h = harness(async () => { throw new Error("permission-denied"); });
  h.auth({ uid: "staff" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.starts.length, 0);
  assert.equal(h.states.at(-1).status, "blocked");
});

test("dispose invalidates pending resolutions and unsubscribes", async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const h = harness(() => pending);
  h.auth({ uid: "owner" });
  h.gate.dispose();
  release(activeOwner("owner"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.starts.length, 0);
  assert.equal(h.states.at(-1).status, "disposed");
});
