/**
 * Resolve the authenticated app role through the Worker authority.
 * The caller must wait for Firebase Auth first and pass its current user.
 * A transport/server error never falls back to another role or local data.
 */
function fail(code, status = 503) {
  throw Object.assign(new Error(code), { code, status });
}
function validateEndpoint(value) {
  let url;
  try { url = new URL(String(value || "")); } catch { fail("gateway_endpoint_invalid", 500); }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    fail("gateway_endpoint_must_use_https", 500);
  }
  if (url.username || url.password || url.search || url.hash) fail("gateway_endpoint_invalid", 500);
  return url.toString().replace(/\/$/, "");
}
async function readJson(response) {
  try { return await response.json(); } catch { fail("gateway_invalid_response", 502); }
}
async function request(fetchImpl, url, token) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: { authorization: "Bearer " + token },
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    });
  } catch {
    fail("gateway_transport_unavailable", 503);
  }
  return { response, body: await readJson(response) };
}

/**
 * @returns {{role:"owner",uid:string,state:object}|{role:"employee",uid:string,catalog:object}}
 */
export async function resolveAuthenticatedRole({ user, endpoint, fetchImpl = fetch }) {
  if (!user || typeof user.uid !== "string" || !user.uid ||
      typeof user.getIdToken !== "function") fail("firebase_auth_required", 401);
  if (typeof fetchImpl !== "function") fail("gateway_fetch_unavailable", 500);
  const base = validateEndpoint(endpoint);
  let token;
  try { token = await user.getIdToken(); } catch { fail("firebase_token_unavailable", 401); }
  if (typeof token !== "string" || !token) fail("firebase_token_unavailable", 401);

  const manager = await request(fetchImpl, base + "/api/manager/state", token);
  if (manager.response.ok && manager.body && manager.body.ok === true &&
      manager.body.state && typeof manager.body.state === "object") {
    return Object.freeze({ role: "owner", uid: user.uid, state: manager.body.state });
  }
  const managerCode = manager.body && manager.body.error;
  if (manager.response.status !== 403 || managerCode !== "manager_owner_required") {
    fail(typeof managerCode === "string" ? managerCode : "manager_bootstrap_rejected",
      manager.response.status >= 400 && manager.response.status <= 599 ? manager.response.status : 502);
  }

  const employee = await request(fetchImpl, base + "/api/employee/catalog", token);
  const catalog = employee.body && employee.body.catalog;
  if (!employee.response.ok || !employee.body || employee.body.ok !== true ||
      !catalog || !Array.isArray(catalog.items) ||
      !Number.isSafeInteger(catalog.stockRevision) || catalog.stockRevision < 0) {
    const code = employee.body && typeof employee.body.error === "string"
      ? employee.body.error : "employee_bootstrap_rejected";
    fail(code, employee.response.status >= 400 && employee.response.status <= 599
      ? employee.response.status : 502);
  }
  return Object.freeze({ role: "employee", uid: user.uid, catalog });
}
