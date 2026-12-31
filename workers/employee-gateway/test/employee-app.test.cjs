"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../../..");
const employee = fs.readFileSync(path.join(root, "js/employee-app.js"), "utf8");
const startup = fs.readFileSync(path.join(root, "js/secure-startup.js"), "utf8");

test("employee interface is isolated behind a verified employee session", () => {
  assert.ok(employee.includes('session.role !== "employee"'));
  assert.ok(employee.includes("context.session !== session"));
  assert.ok(employee.includes("session.uid"));
  assert.ok(employee.includes("session.workspaceId"));
});

test("employee interface reads only the non-financial catalog projection", () => {
  assert.ok(employee.includes('"employeeCatalogMeta"'));
  assert.ok(employee.includes('"employeeCatalogGenerations"'));
  assert.ok(!/collection\(context\.db,\s*["'](?:stk|mov|sal|pur|cats|whs|whf|inv|invg|stkg)["']/.test(employee));
  assert.ok(!/\b(?:window\.)?localStorage\s*(?:\.|\[)/.test(employee));
  assert.ok(!employee.includes("purchasePrice"));
  assert.ok(!employee.includes("costPrice"));
  assert.ok(!employee.includes("profit"));
});

test("employee can submit a pending sale request but cannot write canonical business records", () => {
  assert.ok(employee.includes('"saleRequests"'));
  assert.ok(employee.includes('status: "pending"'));
  assert.ok(employee.includes("api.setDoc"));
  assert.ok(!/collection\(context\.db,\s*["'](?:stk|mov|sal|pur)["']/.test(employee));
  assert.ok(!employee.includes("api.runTransaction"));
  assert.ok(employee.includes("لم تُخصم الكميات ولم تُنشأ فاتورة بعد"));
});

test("employee startup is selected only after verified workspace role resolution", () => {
  const resolverStart = startup.indexOf("async function discoverWorkspace");
  const handlerStart = startup.indexOf("async function handleUser");
  const initializeStart = startup.indexOf("async function initialize", handlerStart);
  assert.ok(resolverStart >= 0 && handlerStart > resolverStart && initializeStart > handlerStart);
  const resolver = startup.slice(resolverStart, handlerStart);
  const handler = startup.slice(handlerStart, initializeStart);
  assert.ok(resolver.includes('manager.role === "manager" && manager.active === true'));
  assert.ok(resolver.includes('"stores", uid, "members", uid'));
  assert.ok(resolver.includes('user.emailVerified === true'));
  assert.ok(resolver.includes('storeMember.role !== "employee"'));
  assert.ok(resolver.includes("storeMember.uid !== uid"));
  assert.ok(resolver.includes("memberEmail !== authEmail"));
  assert.ok(resolver.includes("storeMember.active !== true"));
  assert.ok(resolver.includes('"storeAccess", "current"'));
  assert.ok(resolver.includes('locatorSnap.exists()'));
  assert.ok(resolver.includes('locatorSnap.exists()'));
  assert.ok(resolver.includes('return { role: "employee", workspaceId: storeId }'));
  assert.ok(handler.includes('membership.role === "owner"'));
  assert.ok(handler.includes("await startEmployeeApp(user, membership)"));
  assert.ok(startup.includes('await loadScript("js/employee-app.js")'));
  assert.ok(!handler.includes("js/measurement-app.js"));
});

test("employee request history queries only the signed-in employee's own requests", () => {
  const history = fs.readFileSync(path.join(root, "js/employee-request-history.js"), "utf8");
  assert.ok(startup.includes('await loadScript("js/employee-request-history.js")'));
  assert.ok(history.includes('api.collection(context.db, "stores", session.workspaceId, "saleRequests")'));
  assert.ok(history.includes('api.where("createdBy", "==", session.uid)'));
  assert.ok(!history.includes('api.collection(context.db, "workspaces", session.workspaceId, "saleRequests")'));
  assert.ok(history.includes('api.orderBy("createdAt", "desc")'));
  assert.ok(history.includes('api.limit(30)'));
  assert.ok(history.includes('data.createdBy !== session.uid'));
  assert.ok(!/collection\(context\.db,\s*["'](?:stk|mov|sal|pur|cats|whs|whf|inv|invg|stkg)["']/.test(history));
  assert.ok(!history.includes("localStorage"));
});
