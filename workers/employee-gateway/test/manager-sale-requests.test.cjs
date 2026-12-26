"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../../..");
const manager = fs.readFileSync(path.join(root, "js/manager-sale-requests.js"), "utf8");
const startup = fs.readFileSync(path.join(root, "js/secure-startup.js"), "utf8");
test("manager request inbox is loaded only in the owner startup path", () => {
  const ownerStart = startup.indexOf("async function startOwnerApp");
  const employeeStart = startup.indexOf("async function startEmployeeApp");
  const ownerBody = startup.slice(ownerStart, employeeStart);
  const employeeBody = startup.slice(employeeStart, startup.indexOf("async function handleUser", employeeStart));
  assert.ok(ownerBody.includes("js/manager-sale-requests.js"));
  assert.ok(!employeeBody.includes("manager-sale-requests.js"));
});
test("manager inbox requires the verified owner session and workspace match", () => {
  assert.ok(manager.includes('session.role !== "owner"'));
  assert.ok(manager.includes("session.uid !== session.workspaceId"));
  assert.ok(manager.includes("context.session !== session"));
});
test("manager inbox can read and reject pending requests but cannot approve or alter stock", () => {
  assert.ok(manager.includes('api.collection(context.db, "workspaces", session.workspaceId, "saleRequests")'));
  assert.ok(manager.includes("api.getDocs(ref)"));
  assert.ok(manager.includes('status: "rejected"'));
  assert.ok(manager.includes("api.serverTimestamp()"));
  assert.ok(!manager.includes('status: "approved"'));
  const inboxStart = manager.indexOf('var panel = document.createElement("section");');
  assert.notEqual(inboxStart, -1, "manager inbox section must exist");
  const inbox = manager.slice(inboxStart);
  assert.ok(!inbox.includes('"employeeCatalog'));
  assert.ok(!/\\b(?:stk|mov|sal|pur)\\b/.test(inbox));
  assert.ok(!inbox.includes("localStorage"));
});
