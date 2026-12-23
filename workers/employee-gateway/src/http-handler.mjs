import { createEmployeeLegacySale } from "./employee-legacy-sale.mjs";
import { editEmployeeSalePrices } from "./employee-sale-price-edit.mjs";
import { readEmployeeCatalog } from "./employee-catalog.mjs";
import { applyManagerLegacyOperation } from "./manager-legacy-operation.mjs";
import { setEmployeeMembership } from "./employee-membership.mjs";
import { readManagerState } from "./manager-state.mjs";
import { createFirestoreRestClient } from "./firestore-rest.mjs";
import { createGoogleServiceAccessToken } from "./google-service-token.mjs";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}
function bearer(value) {
  const match = /^Bearer\s+(.+)$/i.exec(value || "");
  return match ? match[1] : null;
}
function fail(code, status = 400) {
  throw Object.assign(new Error(code), { code, status });
}
async function lookupFirebaseIdentity(idToken, env, fetchImpl = fetch) {
  if (!env.FIREBASE_WEB_API_KEY) fail("server_not_configured", 503);
  let response;
  try {
    response = await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(env.FIREBASE_WEB_API_KEY), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    fail("auth_service_unavailable", 503);
  }
  if (!response.ok) fail("unauthorized", 401);
  const payload = await response.json();
  const user = payload && payload.users && payload.users[0];
  if (!user || !user.localId || user.disabled) fail("unauthorized", 401);
  return { uid: user.localId };
}
function cors(response, origin, allowedOrigin) {
  const headers = new Headers(response.headers);
  if (origin && allowedOrigin && origin === allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
  return new Response(response.body, { status: response.status, headers });
}

export function createEmployeeGatewayHandler({
  lookupIdentity = lookupFirebaseIdentity,
  createDb,
  getServiceToken = createGoogleServiceAccessToken,
  createSale = createEmployeeLegacySale,
  editSalePrices = editEmployeeSalePrices,
  readCatalog = readEmployeeCatalog,
  createManagerOperation = applyManagerLegacyOperation,
  updateEmployeeMembership = setEmployeeMembership,
  getManagerState = readManagerState,
  now = () => Date.now()
}) {
  return async function fetchHandler(request, env) {
    const origin = request.headers.get("Origin");
    if (!env.APP_ORIGIN || !env.FIREBASE_PROJECT_ID || !env.OWNER_UID || !env.WORKSPACE_ID) {
      return json({ error: "server_not_configured" }, 503);
    }
    if (request.method === "OPTIONS") {
      if (origin !== env.APP_ORIGIN) return json({ error: "origin_not_allowed" }, 403);
      return cors(new Response(null, { status: 204 }), origin, env.APP_ORIGIN);
    }
    const url = new URL(request.url);
    const employeeCatalogRoute = url.pathname === "/api/employee/catalog";
    const employeeSaleRoute = url.pathname === "/api/employee/sales";
    const employeeSalePriceEditRoute = url.pathname === "/api/employee/sale-price-edits";
    const managerOperationRoute = url.pathname === "/api/manager/operations";
    const managerEmployeeRoute = url.pathname === "/api/manager/employees";
    const managerStateRoute = url.pathname === "/api/manager/state";
    if (!employeeCatalogRoute && !employeeSaleRoute && !employeeSalePriceEditRoute && !managerOperationRoute && !managerEmployeeRoute && !managerStateRoute) return cors(json({ error: "not_found" }, 404), origin, env.APP_ORIGIN);
    if (((employeeCatalogRoute || managerStateRoute) && request.method !== "GET") || (!(employeeCatalogRoute || managerStateRoute) && request.method !== "POST")) return cors(json({ error: "method_not_allowed" }, 405), origin, env.APP_ORIGIN);
    if (origin !== env.APP_ORIGIN) return json({ error: "origin_not_allowed" }, 403);

    try {
      const token = bearer(request.headers.get("Authorization"));
      if (!token || token.length > 10000) fail("unauthorized", 401);
      const length = Number(request.headers.get("Content-Length") || 0);
      if (length > 64000) fail("request_too_large", 413);
      let body = {};
      if (!(employeeCatalogRoute || managerStateRoute)) {
        let raw;
        try { raw = await request.text(); } catch { fail("invalid_json", 400); }
        if (new TextEncoder().encode(raw).length > 64000) fail("request_too_large", 413);
        try { body = JSON.parse(raw); } catch { fail("invalid_json", 400); }
        if (!body || typeof body !== "object" || Array.isArray(body)) fail("invalid_request", 400);
        if (employeeSaleRoute && (!body.sale || typeof body.sale !== "object" || Array.isArray(body.sale))) fail("invalid_request", 400);
        if (employeeSalePriceEditRoute && (!body.operationId || !body.saleId || !Array.isArray(body.edits))) fail("invalid_request", 400);
        if (managerOperationRoute && (!body.operationId || !body.operationType || !Array.isArray(body.changes))) fail("invalid_request", 400);
        if (managerEmployeeRoute && (typeof body.employeeUid !== "string" || typeof body.active !== "boolean")) fail("invalid_request", 400);
      }
      const identity = await lookupIdentity(token, env);
      if (!identity || !identity.uid) fail("unauthorized", 401);
      // Owner/workspace and actor identity are always server-derived.
      const accessToken = await getServiceToken(env);
      const db = createDb({
        projectId: env.FIREBASE_PROJECT_ID,
        accessToken,
        emulatorHost: env.FIRESTORE_EMULATOR_HOST || ""
      });
      if (managerStateRoute) {
        const state = await getManagerState({ db, ownerUid: env.OWNER_UID, actorUid: identity.uid });
        return cors(json({ ok: true, state }, 200), origin, env.APP_ORIGIN);
      }
      if (employeeCatalogRoute) {
        const catalog = await readCatalog({
          db, ownerUid: env.OWNER_UID, workspaceId: env.WORKSPACE_ID,
          actorUid: identity.uid, now: now()
        });
        return cors(json({ ok: true, catalog }, 200), origin, env.APP_ORIGIN);
      }
      if (employeeSaleRoute) {
        const receipt = await createSale({
          db, ownerUid: env.OWNER_UID, workspaceId: env.WORKSPACE_ID,
          actorUid: identity.uid, sale: body.sale, now: now()
        });
        return cors(json({ ok: true, idempotencyKey: String(body.sale.idempotencyKey || ""), receipt }, 201), origin, env.APP_ORIGIN);
      }
      if (employeeSalePriceEditRoute) {
        const receipt = await editSalePrices({
          db, ownerUid: env.OWNER_UID, workspaceId: env.WORKSPACE_ID,
          actorUid: identity.uid, operationId: body.operationId,
          saleId: body.saleId, edits: body.edits, now: now()
        });
        return cors(json({ ok: true, operationId: String(body.operationId), receipt }, 200), origin, env.APP_ORIGIN);
      }
      if (managerEmployeeRoute) {
        const membership = await updateEmployeeMembership({
          db, ownerUid: env.OWNER_UID, actorUid: identity.uid,
          workspaceId: env.WORKSPACE_ID, employeeUid: body.employeeUid,
          active: body.active, now: now()
        });
        return cors(json({ ok: true, employee: membership }, 200), origin, env.APP_ORIGIN);
      }
      const receipt = await createManagerOperation({
        db, ownerUid: env.OWNER_UID, actorUid: identity.uid,
        operationId: body.operationId, operationType: body.operationType,
        expectedRevision: body.expectedRevision, changes: body.changes, now: now()
      });
      return cors(json({ ok: true, operationId: String(body.operationId), receipt }, 200), origin, env.APP_ORIGIN);
    } catch (error) {
      const status = Number.isInteger(error && error.status) ? error.status : 400;
      const code = /^[a-z0-9_]{2,80}$/.test(String(error && error.code || "")) ? error.code : "sale_rejected";
      return cors(json({ ok: false, error: code }, status), origin, env.APP_ORIGIN);
    }
  };
}

export default {
  fetch: createEmployeeGatewayHandler({
    createDb: options => createFirestoreRestClient(options),
    createSale: createEmployeeLegacySale,
    editSalePrices: editEmployeeSalePrices,
    readCatalog: readEmployeeCatalog,
    createManagerOperation: applyManagerLegacyOperation
  })
};
