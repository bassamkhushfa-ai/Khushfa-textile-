/**
 * Browser transport for the owner transaction gateway.
 * It deliberately performs no local persistence: callers apply the receipt
 * only after commitOwnerOperation validates the acknowledgement.
 */
function fail(code, status = 503) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  throw error;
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

export function createManagerGatewaySender({
  endpoint,
  fetchImpl = fetch,
  timeoutMs = 12000
}) {
  const base = validateEndpoint(endpoint);
  if (typeof fetchImpl !== "function") fail("gateway_fetch_unavailable", 500);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    fail("gateway_timeout_invalid", 500);
  }

  return async function sendManagerOperation({ token, request }) {
    if (typeof token !== "string" || !token) fail("manager_auth_required", 401);
    if (!request || typeof request !== "object") fail("invalid_manager_request", 400);
    const operationId = String(request.idempotencyKey || "");
    const operationType = String(request.operation || "");
    const payload = request.payload;
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(operationId)) fail("invalid_idempotency_key", 400);
    if (!operationType || operationType.length > 80 || !payload || typeof payload !== "object" ||
        !Number.isSafeInteger(payload.expectedRevision) || payload.expectedRevision < 0 ||
        !Array.isArray(payload.changes) || payload.changes.length < 1 || payload.changes.length > 20) {
      fail("invalid_manager_request", 400);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(base + "/api/manager/operations", {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          operationId,
          operationType,
          expectedRevision: payload.expectedRevision,
          changes: payload.changes
        }),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal
      });
    } catch {
      fail("gateway_transport_unavailable", 503);
    } finally {
      clearTimeout(timer);
    }

    let body;
    try { body = await response.json(); } catch { fail("gateway_invalid_response", 502); }
    if (!response.ok || !body || body.ok !== true || body.operationId !== operationId ||
        !body.receipt || typeof body.receipt !== "object" ||
        body.receipt.status !== "committed" || body.receipt.operationId !== operationId) {
      const code = body && typeof body.error === "string" && /^[a-z0-9_]{2,80}$/.test(body.error)
        ? body.error
        : "gateway_operation_rejected";
      fail(code, response.ok ? 502 : (response.status >= 400 && response.status <= 599 ? response.status : 502));
    }
    return {
      ok: true,
      idempotencyKey: operationId,
      receipt: body.receipt
    };
  };
}


/**
 * Browser transport for an employee cash sale.
 * No local state is changed here; the caller must wait for the validated
 * server receipt before applying any returned data to the UI.
 */
export function createEmployeeGatewaySender({
  endpoint,
  fetchImpl = fetch,
  timeoutMs = 12000
}) {
  const base = validateEndpoint(endpoint);
  if (typeof fetchImpl !== "function") fail("gateway_fetch_unavailable", 500);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    fail("gateway_timeout_invalid", 500);
  }

  return async function sendEmployeeSale({ token, sale }) {
    if (typeof token !== "string" || !token) fail("employee_auth_required", 401);
    if (!sale || typeof sale !== "object" || Array.isArray(sale)) fail("invalid_employee_sale", 400);
    const idempotencyKey = String(sale.idempotencyKey || "");
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(idempotencyKey)) fail("invalid_idempotency_key", 400);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(base + "/api/employee/sales", {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json"
        },
        body: JSON.stringify({ sale }),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal
      });
    } catch {
      fail("gateway_transport_unavailable", 503);
    } finally {
      clearTimeout(timer);
    }

    let body;
    try { body = await response.json(); } catch { fail("gateway_invalid_response", 502); }
    if (!response.ok || !body || body.ok !== true ||
        body.idempotencyKey !== idempotencyKey ||
        !body.receipt || typeof body.receipt !== "object" ||
        body.receipt.status !== "committed") {
      const code = body && typeof body.error === "string" && /^[a-z0-9_]{2,80}$/.test(body.error)
        ? body.error
        : "gateway_sale_rejected";
      fail(code, response.ok ? 502 : (response.status >= 400 && response.status <= 599 ? response.status : 502));
    }
    return { ok: true, idempotencyKey, receipt: body.receipt };
  };
}


/**
 * Read-only employee catalog transport. The server response is projected
 * to the employee-safe fields; callers must render this result without
 * substituting the manager's local inventory arrays.
 */
export function createEmployeeCatalogFetcher({
  endpoint,
  fetchImpl = fetch,
  timeoutMs = 12000
}) {
  const base = validateEndpoint(endpoint);
  if (typeof fetchImpl !== "function") fail("gateway_fetch_unavailable", 500);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    fail("gateway_timeout_invalid", 500);
  }

  return async function fetchEmployeeCatalog({ token }) {
    if (typeof token !== "string" || !token) fail("employee_auth_required", 401);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(base + "/api/employee/catalog", {
        method: "GET",
        headers: { authorization: "Bearer " + token },
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal
      });
    } catch {
      fail("gateway_transport_unavailable", 503);
    } finally {
      clearTimeout(timer);
    }

    let body;
    try { body = await response.json(); } catch { fail("gateway_invalid_response", 502); }
    const catalog = body && body.catalog;
    if (!response.ok || !body || body.ok !== true || !catalog ||
        !Array.isArray(catalog.items) ||
        !Number.isSafeInteger(catalog.stockRevision) || catalog.stockRevision < 0) {
      const code = body && typeof body.error === "string" && /^[a-z0-9_]{2,80}$/.test(body.error)
        ? body.error
        : "gateway_catalog_rejected";
      fail(code, response.ok ? 502 : (response.status >= 400 && response.status <= 599 ? response.status : 502));
    }

    const items = catalog.items.map(item => {
      if (!item || typeof item !== "object" || Array.isArray(item) ||
          typeof item.id !== "string" || typeof item.name !== "string" ||
          !Array.isArray(item.rolls) || !Number.isFinite(item.quantity)) {
        fail("gateway_catalog_invalid", 502);
      }
      return {
        id: item.id,
        name: item.name,
        num: String(item.num || ""),
        ws: String(item.ws == null ? "" : item.ws),
        rt: String(item.rt == null ? "" : item.rt),
        quantity: item.quantity,
        rolls: item.rolls.map(roll => {
          if (!roll || typeof roll !== "object" || Array.isArray(roll) ||
              typeof roll.rollId !== "string" || !Number.isFinite(roll.quantity)) {
            fail("gateway_catalog_invalid", 502);
          }
          return {
            rollId: roll.rollId,
            warehouse: String(roll.warehouse || ""),
            name: String(roll.name || ""),
            quantity: roll.quantity
          };
        })
      };
    });
    return { items, stockRevision: catalog.stockRevision };
  };
}


/**
 * Read the owner-only authoritative bootstrap state. This is not a lease:
 * callers must not infer that the manager device is online or synchronized.
 */
export function createManagerStateFetcher({
  endpoint,
  fetchImpl = fetch,
  timeoutMs = 12000
}) {
  const base = validateEndpoint(endpoint);
  if (typeof fetchImpl !== "function") fail("gateway_fetch_unavailable", 500);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    fail("gateway_timeout_invalid", 500);
  }

  return async function fetchManagerState({ token }) {
    if (typeof token !== "string" || !token) fail("manager_auth_required", 401);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(base + "/api/manager/state", {
        method: "GET",
        headers: { authorization: "Bearer " + token },
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal
      });
    } catch {
      fail("gateway_transport_unavailable", 503);
    } finally {
      clearTimeout(timer);
    }

    let body;
    try { body = await response.json(); } catch { fail("gateway_invalid_response", 502); }
    const state = body && body.state;
    if (!response.ok || !body || body.ok !== true || !state ||
        typeof state.enabled !== "boolean" ||
        typeof state.onlineOnly !== "boolean" ||
        !Number.isSafeInteger(state.stockRevision) || state.stockRevision < 0 ||
        !(state.nextInvoiceNumber === null ||
          (Number.isSafeInteger(state.nextInvoiceNumber) && state.nextInvoiceNumber > 0))) {
      const code = body && typeof body.error === "string" && /^[a-z0-9_]{2,80}$/.test(body.error)
        ? body.error
        : "gateway_manager_state_invalid";
      fail(code, response.ok ? 502 : (response.status >= 400 && response.status <= 599 ? response.status : 502));
    }
    return {
      enabled: state.enabled,
      onlineOnly: state.onlineOnly,
      stockRevision: state.stockRevision,
      nextInvoiceNumber: state.nextInvoiceNumber
    };
  };
}



/**
 * Browser transport for editing unit prices on an already-saved employee sale.
 * Only line indexes and new unit prices are sent; no local invoice mutation
 * occurs here. The caller must wait for this committed receipt before refresh.
 */
export function createEmployeeSalePriceEditor({
  endpoint,
  fetchImpl = fetch,
  timeoutMs = 12000
}) {
  const base = validateEndpoint(endpoint);
  if (typeof fetchImpl !== "function") fail("gateway_fetch_unavailable", 500);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    fail("gateway_timeout_invalid", 500);
  }

  return async function editEmployeeSalePricesRequest({ token, operationId, saleId, edits }) {
    if (typeof token !== "string" || !token) fail("employee_auth_required", 401);
    const op = String(operationId || "");
    const sale = String(saleId || "");
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(op)) fail("invalid_idempotency_key", 400);
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(sale)) fail("invalid_sale_id", 400);
    if (!Array.isArray(edits) || edits.length < 1 || edits.length > 4) fail("invalid_price_edits", 400);
    const safeEdits = edits.map(edit => {
      if (!edit || typeof edit !== "object" || Array.isArray(edit) ||
          !Number.isSafeInteger(edit.lineIndex) || edit.lineIndex < 0) fail("invalid_price_edit", 400);
      const raw = String(edit.newPrice == null ? "" : edit.newPrice).trim();
      if (!/^(?:\\d+(?:\\.\\d*)?|\\.\\d+)$/.test(raw)) fail("invalid_unit_price", 400);
      const newPrice = Number(raw);
      if (!Number.isFinite(newPrice) || newPrice <= 0) fail("invalid_unit_price", 400);
      return { lineIndex: edit.lineIndex, newPrice: Math.round((newPrice + Number.EPSILON) * 100) / 100 };
    });
    if (new Set(safeEdits.map(edit => edit.lineIndex)).size !== safeEdits.length) {
      fail("duplicate_price_edit", 400);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(base + "/api/employee/sale-price-edits", {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json"
        },
        body: JSON.stringify({ operationId: op, saleId: sale, edits: safeEdits }),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal
      });
    } catch {
      fail("gateway_transport_unavailable", 503);
    } finally {
      clearTimeout(timer);
    }

    let body;
    try { body = await response.json(); } catch { fail("gateway_invalid_response", 502); }
    if (!response.ok || !body || body.ok !== true || body.operationId !== op ||
        !body.receipt || typeof body.receipt !== "object" ||
        body.receipt.status !== "committed" || body.receipt.operationId !== op) {
      const code = body && typeof body.error === "string" && /^[a-z0-9_]{2,80}$/.test(body.error)
        ? body.error
        : "gateway_price_edit_rejected";
      fail(code, response.ok ? 502 : (response.status >= 400 && response.status <= 599 ? response.status : 502));
    }
    return { ok: true, operationId: op, receipt: body.receipt };
  };
}
