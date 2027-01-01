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

test("employee interface fails closed for catalog and sale requests while preserving saved invoice price editing", () => {
  assert.ok(employee.includes("قواعد Firestore المنشورة لا تسمح بعد بقراءة كتالوج الموظف أو إنشاء طلبات البيع"));
  assert.ok(employee.includes("لم تُرسل الواجهة أي قراءة أو كتابة لهذين المسارين"));
  const gate = employee.indexOf("Production Firestore rules do not currently authorize");
  const gateReturn = employee.indexOf("  return;", gate);
  assert.ok(gate >= 0 && gateReturn > gate);
  assert.ok(!employee.slice(gateReturn).includes("api.getDoc("));
  assert.ok(!employee.slice(gateReturn).includes("api.getDocs("));
  assert.ok(!employee.slice(gateReturn).includes("api.setDoc("));
  assert.ok(!employee.slice(gateReturn).includes("employeeCatalogMeta"));
  assert.ok(!employee.slice(gateReturn).includes("saleRequests"));
  assert.ok(startup.includes('js/employee-invoice-prices.js'));
  assert.ok(!employee.includes("purchasePrice"));
  assert.ok(!employee.includes("costPrice"));
  assert.ok(!employee.includes("profit"));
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

test("employee request history performs no Firestore query while production rules deny saleRequests", () => {
  const history = fs.readFileSync(path.join(root, "js/employee-request-history.js"), "utf8");
  const gate = history.indexOf("currently deployed production rules");
  const gateReturn = history.indexOf("  return;", gate);
  assert.ok(gate >= 0 && gateReturn > gate);
  assert.ok(!history.slice(gateReturn).includes("api.getDocs("));
  assert.ok(!history.slice(gateReturn).includes("api.collection("));
  assert.ok(startup.includes('await loadScript("js/employee-request-history.js")'));
});
