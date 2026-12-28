"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.resolve(__dirname, "../../../js/firebase-sync.js"), "utf8");

test("sync exits before touching shared local storage without a verified owner session", () => {
  const gate = source.indexOf("if(!initialSession||!validOwnerSession(initialSession.uid))return;");
  const storageRead = source.indexOf('localStorage.getItem(MK)');
  assert.ok(gate >= 0 && storageRead > gate);
});

test("owner session requires role, matching auth UID, and owner workspace identity", () => {
  const start = source.indexOf("function validOwnerSession(authUid)");
  const end = source.indexOf("var initialSession", start);
  const body = source.slice(start, end);
  assert.ok(body.includes('session.role==="owner"'));
  assert.ok(body.includes("session.uid===authUid"));
  assert.ok(body.includes("session.workspaceId===authUid"));
});

test("auth listener refuses non-owner and mismatched Firebase identities", () => {
  assert.ok(source.includes("if(u&&validOwnerSession(u.uid))"));
  assert.ok(!source.includes("if(u){\n        uid=u.uid"));
});

test("every cloud entry point is guarded at execution time", () => {
  const checks = [
    "function push(){\n    if(!validOwnerSession(uid)",
    "function listen(){\n    if(!validOwnerSession(uid)",
    "function onDocs(col,docs){\n    if(!validOwnerSession(uid)",
    "window.__ks=function(){if(!validOwnerSession(uid)",
    "if(!validOwnerSession(uid)){rej(\"unauthorized\")",
    "if(validOwnerSession(uid)&&fb&&uid)"
  ];
  for (const check of checks) assert.ok(source.includes(check), "missing guard: " + check);
});

test("conflict resolution cannot mutate local app state without owner session", () => {
  assert.ok(source.includes("function resolveConflict(key,choice){\n    if(!validOwnerSession(uid))return;"));
});


test("generic owner sync refuses to overwrite an archived material legacy record", () => {
  assert.ok(source.includes('col==="stk"?fb.doc(fb.db,"workspaces",uid,"stockMaterialArchives",id):null'));
  assert.ok(source.includes('if(col==="stk"&&materialArchive&&materialArchive.exists())'));
  assert.ok(source.includes('archivedError.code="material_archived"'));
});
