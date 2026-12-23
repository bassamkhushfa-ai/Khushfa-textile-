const MAX_LINES = 4;
const MAX_DEDUCTIONS = 4;
const MAX_PARTITIONS = 2;

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (!env.APP_ORIGIN) return json({ error: "server_not_configured" }, 503);
    if (request.method === "OPTIONS") {
      if (origin !== env.APP_ORIGIN) return json({ error: "origin_not_allowed" }, 403);
      return cors(new Response(null, { status: 204 }), env, origin);
    }
    if (new URL(request.url).pathname !== "/api/sales") return cors(json({ error: "not_found" }, 404), env, origin);
    if (request.method !== "POST") return cors(json({ error: "method_not_allowed" }, 405), env, origin);
    if (origin !== env.APP_ORIGIN) return json({ error: "origin_not_allowed" }, 403);

    try {
      const token = bearer(request.headers.get("Authorization"));
      if (!token) return cors(json({ error: "unauthorized" }, 401), env, origin);
      const identity = await lookupFirebaseIdentity(token, env);
      const body = await request.json();
      const normalized = validateSaleRequest(body);
      const result = await commitSale(normalized, identity.localId, env);
      return cors(json({ ok: true, saleId: result.saleId, total: normalized.total }, 201), env, origin);
    } catch (error) {
      const status = error.status || 400;
      return cors(json({ error: error.code || "sale_rejected" }, status), env, origin);
    }
  }
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
}
function cors(response, env, origin) {
  const headers = new Headers(response.headers);
  if (origin && env.APP_ORIGIN && origin === env.APP_ORIGIN) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  return new Response(response.body, { status: response.status, headers });
}
function fail(code, status = 400) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  throw error;
}
function bearer(value) {
  const match = /^Bearer\s+(.+)$/i.exec(value || "");
  return match ? match[1] : null;
}
async function lookupFirebaseIdentity(idToken, env) {
  if (!env.FIREBASE_WEB_API_KEY) fail("server_not_configured", 503);
  let response;
  try {
    response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(12000)
    });
  } catch (cause) {
    const error = new Error("auth_service_unavailable");
    error.code = "auth_service_unavailable";
    error.status = 503;
    throw error;
  }
  if (!response.ok) fail("unauthorized", 401);
  const payload = await response.json();
  const user = payload.users && payload.users[0];
  if (!user || !user.localId || user.disabled) fail("unauthorized", 401);
  return { localId: user.localId };
}
function boundedText(value, maxLength, code) {
  const result = String(value == null ? "" : value).trim();
  if (result.length > maxLength) fail(code);
  return result;
}
export function validateSaleRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("invalid_request");
  const workspaceId = cleanId(input.workspaceId, "invalid_workspace");
  const idempotencyKey = String(input.idempotencyKey || "");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(idempotencyKey)) fail("invalid_idempotency_key");
  const saleNo = String(input.saleNo || "").trim();
  if (!saleNo || saleNo.length > 80) fail("invalid_sale_number");
  const date = boundedText(input.date, 32, "invalid_sale_date");
  const customer = boundedText(input.customer, 200, "invalid_customer");
  const phone = boundedText(input.phone, 40, "invalid_phone");
  const note = boundedText(input.note, 1000, "invalid_note");
  const kind = input.kind == null || input.kind === "" ? "" : String(input.kind);
  if (kind && kind !== "ws" && kind !== "rt") fail("invalid_sale_kind");
  const gross = money(input.gross, "invalid_gross");
  const discount = money(input.discount, "invalid_discount");
  const total = money(input.total, "invalid_total");
  const paid = input.paid == null ? 0 : money(input.paid, "invalid_paid");
  if (discount > gross || Math.abs(total - (gross - discount)) > 0.000001) fail("totals_mismatch");
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > MAX_LINES) fail("invalid_lines");
  if (!Array.isArray(input.deductions) || input.deductions.length < 1 || input.deductions.length > MAX_DEDUCTIONS) fail("invalid_deductions");

  const lines = input.lines.map(line => ({
    itemId: cleanId(line.itemId, "invalid_item"),
    rollId: cleanId(line.rollId, "invalid_roll"),
    partitionId: cleanId(line.partitionId, "invalid_partition"),
    quantity: positive(line.quantity, "invalid_quantity"),
    price: money(line.price, "invalid_price"),
    itemName: boundedText(line.itemName, 200, "invalid_item_name"),
    itemNumber: boundedText(line.itemNumber, 80, "invalid_item_number"),
    rollName: boundedText(line.rollName, 120, "invalid_roll_name")
  }));
  const deductions = input.deductions.map(change => ({
    partitionId: cleanId(change.partitionId, "invalid_partition"),
    rollId: cleanId(change.rollId, "invalid_roll"),
    quantity: positive(change.quantity, "invalid_deduction")
  }));
  const partitions = new Set([...lines, ...deductions].map(x => x.partitionId));
  if (partitions.size > MAX_PARTITIONS) fail("too_many_partitions");
  if (Math.abs(lines.reduce((sum, line) => sum + line.quantity * line.price, 0) - gross) > 0.000001) fail("gross_mismatch");

  const expected = new Map();
  for (const line of lines) {
    const key = line.partitionId + "/" + line.rollId;
    expected.set(key, (expected.get(key) || 0) + line.quantity);
  }
  const actual = new Map();
  for (const change of deductions) {
    const key = change.partitionId + "/" + change.rollId;
    if (actual.has(key)) fail("duplicate_deduction");
    actual.set(key, change.quantity);
  }
  if (expected.size !== actual.size) fail("deductions_mismatch");
  for (const [key, quantity] of expected) {
    if (Math.abs((actual.get(key) || 0) - quantity) > 0.000001) fail("deductions_mismatch");
  }
  return { workspaceId, idempotencyKey, saleNo, date, customer, phone, kind, note, gross, discount, total, paid, lines, deductions };
}
export function validateCatalogPrices(lines, inventoryById, usdToSypRate) {
  const rate = Number(usdToSypRate);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1000000000) {
    fail("workspace_exchange_rate_missing", 503);
  }
  for (const line of lines) {
    const item = inventoryById[line.itemId];
    if (!item) fail("inventory_item_missing", 409);
    const allowedSyp = [item.wholesalePrice, item.retailPrice]
      .filter(value => value !== null && value !== undefined && String(value).trim() !== "")
      .map(Number)
      .filter(value => Number.isFinite(value) && value > 0)
      .map(price => Math.round((price * rate + Number.EPSILON) * 100) / 100);
    if (!allowedSyp.some(price => Math.abs(price - line.price) <= 0.01)) {
      fail("sale_price_not_authorized", 403);
    }
  }
  return true;
}
export function validateRollOwnership(lines, rollByKey, partitionById) {
  for (const line of lines) {
    const key = line.itemId + "/" + line.rollId;
    const roll = rollByKey[key];
    const partition = partitionById[line.partitionId];
    if (!roll) fail("inventory_roll_missing", 409);
    if (!partition) fail("stock_partition_missing", 409);
    if (String(roll.warehouse || "1") !== String(partition.warehouse || "")) {
      fail("roll_warehouse_mismatch", 403);
    }
  }
  return true;
}
function cleanId(value, code) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) fail(code);
  return id;
}
function money(value, code) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) fail(code);
  return value;
}
function positive(value, code) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) fail(code);
  return value;
}
function firestoreValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  const fields = {};
  for (const [key, entry] of Object.entries(value)) fields[key] = firestoreValue(entry);
  return { mapValue: { fields } };
}
function fromFirestoreValue(value) {
  if (!value) return undefined;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("mapValue" in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([k, v]) => [k, fromFirestoreValue(v)]));
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(fromFirestoreValue);
  return undefined;
}
function fromFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, fromFirestoreValue(value)]));
}
function toFields(object) {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, firestoreValue(value)]));
}
function docName(projectId, path) {
  return `projects/${projectId}/databases/(default)/documents/${path}`;
}
async function firestoreRequest(url, options, accessToken) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${accessToken}`, "content-type": "application/json", ...(options && options.headers) },
      signal: AbortSignal.timeout(12000)
    });
  } catch (cause) {
    console.error("Firestore request failed", options?.method || "GET", url, cause?.name || "Error", cause?.message || "");
    const error = new Error("firestore_unavailable");
    error.code = "firestore_unavailable";
    error.status = 504;
    throw error;
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("firestore_error");
    const preconditionFailed = payload.error && (
      payload.error.status === "FAILED_PRECONDITION" ||
      payload.error.status === "ABORTED" ||
      /FAILED_PRECONDITION|ABORTED/i.test(payload.error.message || "")
    );
    const conflict = response.status === 409 || response.status === 412 || preconditionFailed;
    error.code = conflict ? "stock_conflict" : "storage_error";
    error.status = response.status === 404 ? 404 : (conflict ? 409 : 502);
    throw error;
  }
  return payload;
}
function firestoreBase(env) {
  return env.FIRESTORE_EMULATOR_HOST ? `http://${env.FIRESTORE_EMULATOR_HOST}/v1` : "https://firestore.googleapis.com/v1";
}
async function beginTransaction(projectId, accessToken, env) {
  const url = `${firestoreBase(env)}/projects/${projectId}/databases/(default)/documents:beginTransaction`;
  const result = await firestoreRequest(url, { method: "POST", body: JSON.stringify({ options: { readWrite: {} } }) }, accessToken);
  return result.transaction;
}
async function readInTransaction(projectId, path, transaction, accessToken, env) {
  const name = docName(projectId, path);
  const url = `${firestoreBase(env)}/projects/${projectId}/databases/(default)/documents:batchGet`;
  const result = await firestoreRequest(url, {
    method: "POST",
    body: JSON.stringify({ documents: [name], transaction })
  }, accessToken);
  const entry = Array.isArray(result) ? result[0] : result;
  if (entry?.missing) return { exists: false, name };
  if (!entry?.found) fail("invalid_firestore_read_response", 502);
  return {
    exists: true,
    name,
    updateTime: entry.found.updateTime,
    data: fromFields(entry.found.fields)
  };
}
async function commitTransaction(projectId, transaction, writes, accessToken, env) {
  const url = `${firestoreBase(env)}/projects/${projectId}/databases/(default)/documents:commit`;
  return firestoreRequest(url, { method: "POST", body: JSON.stringify({ writes, transaction }) }, accessToken);
}
async function serviceAccessToken(env) {
  if (env.FIRESTORE_EMULATOR_HOST) return "owner";
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64url(JSON.stringify({
    iss: env.FIREBASE_CLIENT_EMAIL,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));
  const unsigned = header + "." + claim;
  const pem = String(env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  const der = pemToArrayBuffer(pem);
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + base64urlBytes(new Uint8Array(signature));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) fail("service_auth_failed", 502);
  const result = await response.json();
  return result.access_token;
}
function base64url(value) {
  return btoa(unescape(encodeURIComponent(value))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function base64urlBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function pemToArrayBuffer(pem) {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
async function commitSale(sale, uid, env) {
  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) fail("server_not_configured", 503);
  const accessToken = await serviceAccessToken(env);
  const projectId = env.FIREBASE_PROJECT_ID;
  const transaction = await beginTransaction(projectId, accessToken, env);
  const memberPath = `workspaces/${sale.workspaceId}/members/${uid}`;
  const member = await readInTransaction(projectId, memberPath, transaction, accessToken, env);
  if (!member.exists || member.data.role !== "employee" || member.data.active !== true) fail("employee_inactive", 403);

  // The FX rate is owner-managed workspace configuration. Never accept it from the employee request.
  const financial = await readInTransaction(
    projectId,
    `workspaces/${sale.workspaceId}/settings/financial`,
    transaction,
    accessToken,
    env
  );
  if (!financial.exists || financial.data.currency !== "USD_SYP") fail("workspace_exchange_rate_missing", 503);
  const usdToSypRate = Number(financial.data.usdToSypRate);
  if (!Number.isFinite(usdToSypRate) || usdToSypRate <= 0 || usdToSypRate > 1000000000) {
    fail("workspace_exchange_rate_missing", 503);
  }

  const inventoryById = {};
  for (const itemId of [...new Set(sale.lines.map(line => line.itemId))]) {
    const item = await readInTransaction(
      projectId,
      `workspaces/${sale.workspaceId}/inventory/${itemId}`,
      transaction,
      accessToken,
      env
    );
    if (!item.exists) fail("inventory_item_missing", 409);
    inventoryById[itemId] = item.data;
  }
  validateCatalogPrices(sale.lines, inventoryById, usdToSypRate);

  const rollByKey = {};
  for (const line of sale.lines) {
    const key = line.itemId + "/" + line.rollId;
    if (!rollByKey[key]) {
      const roll = await readInTransaction(
        projectId,
        `workspaces/${sale.workspaceId}/inventory/${line.itemId}/rolls/${line.rollId}`,
        transaction,
        accessToken,
        env
      );
      if (!roll.exists) fail("inventory_roll_missing", 409);
      rollByKey[key] = roll.data;
    }
  }

  const partitionIds = [...new Set(sale.deductions.map(x => x.partitionId))];
  const partitions = new Map();
  for (const partitionId of partitionIds) {
    const path = `workspaces/${sale.workspaceId}/stockPartitions/${partitionId}`;
    const partition = await readInTransaction(projectId, path, transaction, accessToken, env);
    if (!partition.exists || !partition.data.balances || typeof partition.data.balances !== "object") fail("stock_partition_missing", 409);
    partitions.set(partitionId, partition);
  }
  const partitionById = Object.fromEntries([...partitions.entries()].map(([id, value]) => [id, value.data]));
  validateRollOwnership(sale.lines, rollByKey, partitionById);

  for (const change of sale.deductions) {
    const partition = partitions.get(change.partitionId);
    const current = partition.data.balances[change.rollId];
    if (typeof current !== "number" || current < change.quantity) fail("insufficient_stock", 409);
    partition.data.balances[change.rollId] = current - change.quantity;
  }

  const saleId = sale.idempotencyKey;
  const salePath = `workspaces/${sale.workspaceId}/sales/${saleId}`;
  const existingSale = await readInTransaction(projectId, salePath, transaction, accessToken, env);
  if (existingSale.exists) fail("duplicate_sale", 409);

  const writes = [];
  for (const [partitionId, partition] of partitions) {
    writes.push({
      update: { name: partition.name, fields: toFields({ balances: partition.data.balances, lastSaleId: saleId }) },
      updateMask: { fieldPaths: ["balances", "lastSaleId"] },
      currentDocument: { updateTime: partition.updateTime }
    });
  }
  const saleRecord = {
    saleNo: sale.saleNo,
    date: sale.date,
    customer: sale.customer,
    phone: sale.phone,
    kind: sale.kind,
    note: sale.note,
    paid: sale.paid,
    actorUid: uid,
    createdAt: new Date().toISOString(),
    gross: sale.gross,
    discount: sale.discount,
    total: sale.total,
    lineCount: sale.lines.length,
    lines: sale.lines,
    deductions: sale.deductions
  };
  writes.push({
    update: { name: docName(projectId, salePath), fields: { ...toFields(saleRecord), createdAt: { timestampValue: saleRecord.createdAt } } },
    currentDocument: { exists: false }
  });
  await commitTransaction(projectId, transaction, writes, accessToken, env);
  return { saleId };
}
