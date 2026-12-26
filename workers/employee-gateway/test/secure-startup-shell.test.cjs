"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../../../..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const startup = fs.readFileSync(path.join(root, "js/secure-startup.js"), "utf8");
const sync = fs.readFileSync(path.join(root, "js/firebase-sync.js"), "utf8");

test("index loads only the secure startup before app modules", () => {
  const staticScripts = Array.from(html.matchAll(/<script\\s+src=["']([^"']+)["']/g), match => match[1]);
  assert.deepEqual(staticScripts, ["js/secure-startup.js"]);
  assert.match(html, /<main id="khushfaApp" hidden>/);
  assert.match(html, /id="khushfaGate"/);
});

test("workspace membership must be verified before owner app scripts are injected", () => {
  const membershipCheck = startup.indexOf("var membership = await discoverWorkspace(user.uid)");
  const ownerStart = startup.indexOf("await startOwnerApp(user.uid)");
  assert.ok(membershipCheck >= 0 && ownerStart > membershipCheck);
  assert.match(startup, /owner\.role === "owner" && owner\.active === true/);
  assert.match(startup, /link\.active !== true/);
  assert.match(startup, /member\.role !== "employee" \|\| member\.active !== true/);
});

test("employee path never loads manager application modules", () => {
  const employeeBranch = startup.slice(
    startup.indexOf('if (membership.role === "owner")'),
    startup.indexOf("} catch (error)", startup.indexOf('if (membership.role === "owner")'))
  );
  assert.match(employeeBranch, /واجهة الموظف غير جاهزة بعد/);
  assert.doesNotMatch(employeeBranch, /startOwnerApp|loadScript/);
});

test("owner local storage is namespaced before legacy application modules load", () => {
  const install = startup.indexOf("installOwnerStorage(uid)");
  const scripts = startup.indexOf('var scripts = [');
  const loop = startup.indexOf("await loadScript(scripts[i])");
  assert.ok(install >= 0 && scripts > install && loop > scripts);
  assert.match(startup, /khushfa:workspace-storage:v1:/);
  assert.match(startup, /__legacy_owner_migration_v1__/);
});

test("firebase sync reuses the Firebase app created by the startup gate", () => {
  assert.match(sync, /getApps\(\)\.length\s*\?\s*m\[0\]\.getApp\(\)\s*:\s*m\[0\]\.initializeApp\(CFG\)/);
});
