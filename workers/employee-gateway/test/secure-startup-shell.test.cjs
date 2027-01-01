"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../../..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const startup = fs.readFileSync(path.join(root, "js/secure-startup.js"), "utf8");
const sync = fs.readFileSync(path.join(root, "js/firebase-sync.js"), "utf8");
const photoStore = fs.readFileSync(path.join(root, "js/photo-store.js"), "utf8");
const measurementApp = fs.readFileSync(path.join(root, "js/measurement-app.js"), "utf8");
const managerApp = fs.readFileSync(path.join(root, "js/manager-app.js"), "utf8");
const warehouseHtml = fs.readFileSync(path.join(root, "khushfa-wh-sales.html"), "utf8");

test("index loads only the secure startup before app modules", () => {
  const staticScripts = Array.from(html.matchAll(/<script\s+src=["']([^"']+)["']/g), match => match[1]);
  assert.deepEqual(staticScripts, ["js/secure-startup.js"]);
  assert.ok(html.includes('<main id="khushfaApp" hidden>'));
  assert.ok(html.includes('id="khushfaGate"'));
});

test("standalone warehouse sales page is also gated before its module loads", () => {
  const staticScripts = Array.from(warehouseHtml.matchAll(/<script\s+src=["']([^"']+)["']/g), match => match[1]);
  assert.deepEqual(staticScripts, ["js/secure-startup.js"]);
  assert.ok(warehouseHtml.includes('<main id="khushfaApp" hidden>'));
  assert.ok(warehouseHtml.includes('data-mode="warehouse"'));
});

test("workspace membership must be verified before owner app scripts are injected", () => {
  const membershipCheck = startup.indexOf("async function discoverWorkspace(user)");
  const ownerStart = startup.indexOf("await startOwnerApp(user.uid, user)");
  assert.ok(membershipCheck >= 0 && ownerStart > membershipCheck);
  assert.ok(startup.includes('firestoreApi.doc(db, "stores", uid, "members", uid)'));
  assert.ok(startup.includes("manager.role === \"manager\" && manager.active === true"));
  assert.ok(startup.includes('manager.role === "manager" && manager.active === true'));
  assert.ok(startup.includes('"stores", uid, "members", uid'));
  assert.ok(startup.includes("user.emailVerified === true"));
  assert.ok(startup.includes('"users", uid, "storeAccess", "current"'));
  assert.ok(startup.includes('"stores", storeId, "members", uid'));
  assert.ok(startup.includes("storeMember.uid !== uid"));
  assert.ok(startup.includes("memberEmail !== authEmail"));
  assert.ok(startup.includes('storeMember.role !== "employee" || storeMember.active !== true'));
  assert.ok(startup.includes("A present but invalid locator never falls back."));
});

test("employee loader is isolated from manager modules", () => {
  const employeeStart = startup.indexOf("async function startEmployeeApp");
  const employeeEnd = startup.indexOf("async function handleUser", employeeStart);
  const employeeBody = startup.slice(employeeStart, employeeEnd);
  assert.ok(employeeStart > 0 && employeeEnd > employeeStart);
  assert.ok(employeeBody.includes('await loadScript("js/employee-app.js")'));
  assert.ok(!employeeBody.includes("startOwnerApp"));
  assert.ok(!employeeBody.includes("measurement-app.js"));
  assert.ok(!employeeBody.includes("firebase-sync.js"));
});

test("account switches after startup force a clean page reload", () => {
  assert.ok(startup.includes("if (activeUid && user && user.uid !== activeUid)"));
  assert.ok(startup.includes("window.location.reload();"));
});

test("fresh manager storage does not copy legacy localStorage or IndexedDB", () => {
  const start = startup.indexOf("async function startOwnerApp");
  const end = startup.indexOf("async function startEmployeeApp", start);
  const body = startup.slice(start, end);
  assert.ok(body.includes("installFreshOwnerStorage(uid)"));
  assert.ok(body.includes('"js/measurement-utils.js"'));
  assert.ok(body.includes('"js/manager-app.js"'));
  const freshBranch = body.slice(body.indexOf("} else {"));
  assert.ok(freshBranch.includes("installFreshOwnerStorage(uid)"));
  assert.ok(!freshBranch.includes("prepareWorkspaceDatabases(uid)"));
  assert.ok(!freshBranch.includes("installOwnerStorage(uid)"));
  assert.ok(startup.includes("khushfa:workspace-storage:v2:"));
  assert.ok(startup.includes("khushfa:workspace-db:v2:"));
  assert.match(startup, /legacy localStorage and IndexedDB remain untouched\./i);
  assert.ok(startup.includes("khushfa:workspace-storage:v1:"));
});

test("startup and sync do not enable shared persistent Firestore cache", () => {
  assert.ok(startup.includes("db = firestoreApi.getFirestore(firebaseApp)"));
  assert.ok(!startup.includes("persistentLocalCache"));
  assert.ok(sync.includes("db=F.getFirestore(app)"));
  assert.ok(!sync.includes("persistentLocalCache"));
});

test("firebase sync reuses the Firebase app created by the startup gate", () => {
  assert.ok(sync.includes("m[0].getApps().length?m[0].getApp():m[0].initializeApp(CFG)"));
});


test("employee app is loaded only after trusted membership resolution and never loads manager modules", () => {
  const employeeStart = startup.indexOf("async function startEmployeeApp");
  const employeeEnd = startup.indexOf("async function handleUser", employeeStart);
  const employeeBody = startup.slice(employeeStart, employeeEnd);
  const membershipCheck = startup.indexOf("var membership = await discoverWorkspace(user)");
  const employeeCall = startup.indexOf("await startEmployeeApp(user, membership)", membershipCheck);
  const ownerStart = startup.indexOf("await startOwnerApp(user.uid, user)", membershipCheck);
  assert.ok(employeeStart > 0 && employeeEnd > employeeStart);
  assert.ok(employeeBody.includes('await loadScript("js/employee-app.js")'));
  assert.ok(!employeeBody.includes("startOwnerApp"));
  assert.ok(membershipCheck > 0 && employeeCall > membershipCheck);
  assert.ok(ownerStart > membershipCheck);
  assert.ok(startup.includes("window.KHUSHFA_FIREBASE = Object.freeze"));
  assert.ok(employeeBody.includes("storeId: membership.workspaceId"));
  assert.ok(employeeBody.includes("emailVerified: true"));
  assert.ok(employeeBody.includes("KHUSHFA_STORES_SALE_PRICE_EDIT"));
  assert.ok(employeeBody.includes('js/employee-invoice-prices.js'));
  assert.ok(startup.includes("role: \"employee\""));
});

test("employee catalog UI is read-only and excludes manager financial fields", () => {
  const employee = fs.readFileSync(path.join(root, "js/employee-app.js"), "utf8");
  assert.ok(employee.includes('"employeeCatalogMeta", "current"'));
  assert.ok(employee.includes('"employeeCatalogGenerations", generation, "rolls"'));
  assert.ok(employee.includes("activeGenerationId"));
  assert.ok(employee.includes("api.getDocs(ref)"));
  assert.ok(!/\\blocalStorage\\s*\\./.test(employee));
  // Employees may create a pending sale request only; they must never write
  // manager inventory, invoices, purchases, or financial ledgers directly.
  assert.equal(employee.split("api.setDoc(").length - 1, 1);
  assert.ok(employee.includes('api.doc(context.db, "stores", session.workspaceId, "saleRequests", requestId)'));
  assert.ok(employee.includes('status: "pending"'));
  assert.ok(employee.includes("createdBy: session.uid"));
  assert.ok(!employee.includes("addDoc("));
  assert.ok(!employee.includes("updateDoc("));
  assert.ok(!employee.includes("deleteDoc("));
  assert.ok(!/\\b(?:inventory|invoices|purchases|profits|costs)\\s*[:=]/i.test(employee));
  assert.ok(!employee.includes("سعر الشراء"));
  assert.ok(!employee.includes("الأرباح"));
  assert.ok(!employee.includes("هامش الربح"));
  assert.ok(!/\b(?:buyPrice|purchasePrice|costPrice|profit)\s*[:=]/i.test(employee));
  assert.ok(employee.includes('session.role !== "employee"'));
});

test("standalone warehouse module is injected only through the verified owner startup path", () => {
  const warehouseScripts = startup.indexOf('mode === "warehouse" ? ["khushfa-wh-sales.js"]');
  const ownerStart = startup.indexOf("async function startOwnerApp");
  const ownerEnd = startup.indexOf("async function startEmployeeApp", ownerStart);
  const ownerBody = startup.slice(ownerStart, ownerEnd);
  const employeeStart = startup.indexOf("async function startEmployeeApp");
  const employeeEnd = startup.indexOf("async function handleUser", employeeStart);
  const employeeBody = startup.slice(employeeStart, employeeEnd);

  assert.ok(ownerStart >= 0 && warehouseScripts > ownerStart && warehouseScripts < ownerEnd);
  assert.ok(ownerBody.includes("installOwnerStorage(uid)"));
  assert.ok(ownerBody.includes("await prepareWorkspaceDatabases(uid)"));
  assert.ok(ownerBody.includes('mode === "warehouse" ? ["khushfa-wh-sales.js"]'));
  assert.ok(!employeeBody.includes("khushfa-wh-sales.js"));
  assert.ok(!warehouseHtml.includes('<script src="khushfa-wh-sales.js"'));
  assert.ok(warehouseHtml.includes('<script src="js/secure-startup.js" data-mode="warehouse"></script>'));
});

test("legacy warehouse storage keys are isolated by the owner workspace before the warehouse module loads", () => {
  const legacyKeys = [
    '"khushfa_items_v1"',
    '"khushfa_warehouses_v1"',
    '"khushfa_fx_new_syp_v1"'
  ];
  for (const key of legacyKeys) assert.ok(startup.includes(key), "missing legacy migration key: " + key);
  const ownerInstall = startup.indexOf("installOwnerStorage(uid)");
  const warehouseLoad = startup.indexOf('mode === "warehouse" ? ["khushfa-wh-sales.js"]');
  assert.ok(ownerInstall >= 0 && warehouseLoad > ownerInstall);
  assert.ok(startup.includes('var prefix = "khushfa:workspace-storage:v1:" + encodeURIComponent(uid) + ":"'));
  assert.ok(startup.includes('var target = prefix + key'));
});

test("manager startup loads the production opening stocktake adapter only in the owner path", () => {
  const ownerStart = startup.indexOf("async function startOwnerApp");
  const ownerEnd = startup.indexOf("async function startEmployeeApp", ownerStart);
  const ownerBody = startup.slice(ownerStart, ownerEnd);
  const employeeStart = startup.indexOf("async function startEmployeeApp");
  const employeeEnd = startup.indexOf("async function handleUser", employeeStart);
  const employeeBody = startup.slice(employeeStart, employeeEnd);
  assert.ok(ownerBody.includes('await import("../workers/employee-gateway/src/stores-production-deployed-opening-stocktake.mjs")'));
  assert.ok(!employeeBody.includes("STORES_PRODUCTION_OPENING_STOCKTAKE"));
});

test("manager startup loads production catalog services only in the owner path", () => {
  const ownerStart = startup.indexOf("async function startOwnerApp");
  const ownerEnd = startup.indexOf("async function startEmployeeApp", ownerStart);
  const ownerBody = startup.slice(ownerStart, ownerEnd);
  const employeeStart = startup.indexOf("async function startEmployeeApp");
  const employeeEnd = startup.indexOf("async function handleUser", employeeStart);
  const employeeBody = startup.slice(employeeStart, employeeEnd);
  assert.ok(ownerBody.includes('await import("../workers/employee-gateway/src/stores-production-catalog.mjs")'));
  assert.ok(ownerBody.includes('await import("../workers/employee-gateway/src/stores-production-catalog-reader.mjs")'));
  assert.ok(!employeeBody.includes("STORES_PRODUCTION_CATALOG"));
  assert.ok(!employeeBody.includes("STORES_PRODUCTION_CATALOG_READER"));
});

test("shared curtain and roller algorithms load before the clean manager interface", () => {
  const start = startup.indexOf('var scripts = mode === "warehouse"');
  const end = startup.indexOf("];", start);
  const scripts = startup.slice(start, end);
  assert.ok(scripts.indexOf('"js/measurement-utils.js"') < scripts.indexOf('"js/manager-app.js"'));
  const measurementUtils = fs.readFileSync(path.join(root, "js/measurement-utils.js"), "utf8");
  assert.ok(measurementUtils.includes("function curtainWindowCost("));
  assert.ok(managerApp.includes("U.curtainRoomPrice"));
  assert.ok(managerApp.includes("U.curtainWindowBreakdown"));
});

test("isolated roll-cut preview loads the same calculation utility before its app", () => {
  const previewHtml = fs.readFileSync(path.join(root, "roll-cut-preview/index.html"), "utf8");
  const scripts = Array.from(previewHtml.matchAll(/<script\s+src=["']([^"']+)["']/g), match => match[1]);
  const utilsIndex = scripts.indexOf("../js/measurement-utils.js");
  const appIndex = scripts.indexOf("js/measurement-app.js");
  assert.ok(utilsIndex >= 0 && appIndex > utilsIndex);
  assert.ok(!scripts.includes("js/measurement-utils.js"), "preview must not load a duplicate calculation module");
});

test("employee invite acceptance is processed before workspace discovery and account registration is invitation-gated",()=>{
  assert.ok(startup.includes('params.get("inviteStore")'));
  assert.ok(startup.includes('params.get("inviteId")'));
  assert.ok(startup.includes("createStoresEmployeeInvitationAcceptanceService"));
  assert.ok(startup.includes('await acceptanceService.acceptInvite({ storeId: inviteStore, inviteId: inviteId })'));
  assert.ok(startup.includes("window.history.replaceState"));
  assert.ok(startup.includes("authApi.createUserWithEmailAndPassword"));
  assert.ok(startup.includes("authApi.sendEmailVerification"));
  assert.ok(startup.includes("إنشاء حساب الموظف متاح من رابط دعوة صادر عن المدير فقط"));
  assert.ok(html.includes('id="khGateRegister"'));
});
