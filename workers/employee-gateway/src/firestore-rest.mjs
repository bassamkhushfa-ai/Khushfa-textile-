/**
 * Minimal Firestore REST transaction adapter for the legacy employee gateway.
 * All application decisions stay in the callback; this module owns only
 * transaction boundaries, document conversion, preconditions and read ordering.
 */
function fail(code, status = 502) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  throw error;
}

function toValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail("invalid_firestore_number", 400);
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  if (value && typeof value === "object") {
    if (value.timestampValue) return { timestampValue: value.timestampValue };
    const fields = {};
    for (const [key, entry] of Object.entries(value)) fields[key] = toValue(entry);
    return { mapValue: { fields } };
  }
  fail("unsupported_firestore_value", 400);
}

function fromValue(value) {
  if (!value) return undefined;
  if ("nullValue" in value) return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("mapValue" in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, entry]) => [key, fromValue(entry)]));
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(fromValue);
  return undefined;
}

function fromFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, fromValue(value)]));
}
function toFields(data) {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, toValue(value)]));
}
function cleanPath(path) {
  const value = String(path || "").replace(/^\/+|\/+$/g, "");
  if (!value || value.split("/").some(part => !part || part === "." || part === "..")) fail("invalid_document_path", 400);
  return value;
}
function baseUrl(projectId, emulatorHost) {
  return emulatorHost
    ? "http://" + emulatorHost.replace(/^https?:\/\//, "").replace(/\/$/, "") + "/v1"
    : "https://firestore.googleapis.com/v1";
}

export function createFirestoreRestClient({ projectId, accessToken, emulatorHost = "", fetchImpl = fetch }) {
  if (!/^[A-Za-z0-9-]{3,128}$/.test(String(projectId || "")) || !accessToken || typeof fetchImpl !== "function") {
    fail("firestore_client_not_configured", 503);
  }
  const root = baseUrl(projectId, emulatorHost);
  const resourcePrefix = "projects/" + projectId + "/databases/(default)/documents/";
  const documents = root + "/" + resourcePrefix.slice(0, -1);

  async function request(url, body) {
    let response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: { authorization: "Bearer " + accessToken, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12000)
      });
    } catch {
      fail("firestore_unavailable", 503);
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const status = payload.error && payload.error.status;
      if (status === "ABORTED") fail("firestore_transaction_conflict", 409);
      if (status === "FAILED_PRECONDITION") fail("firestore_precondition_failed", 409);
      if (response.status === 404) fail("firestore_document_missing", 404);
      fail("firestore_request_failed", 502);
    }
    return payload;
  }

  return Object.freeze({
    async runTransaction(work, { maxAttempts = 3 } = {}) {
      if (typeof work !== "function") fail("transaction_callback_required", 400);
      if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) fail("invalid_transaction_attempts", 400);
      let lastError;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const begun = await request(documents + ":beginTransaction", { options: { readWrite: {} } });
        if (!begun.transaction) fail("firestore_transaction_missing", 502);
        const transaction = begun.transaction;
        const writes = [];
        let writePhase = false;
        const context = Object.freeze({
          async get(path) {
            if (writePhase) fail("transaction_read_after_write", 500);
            const clean = cleanPath(path);
            const result = await request(documents + ":batchGet", {
              documents: [documents + "/" + clean],
              transaction
            });
            const entry = Array.isArray(result) ? result[0] : result;
            if (entry && entry.missing) return { exists: false, path: clean, data: null, updateTime: null };
            if (!entry || !entry.found) fail("invalid_firestore_batch_get_response", 502);
            return {
              exists: true,
              path: clean,
              updateTime: entry.found.updateTime || null,
              data: fromFields(entry.found.fields)
            };
          },
          async list(parentPath, collectionId) {
            if (writePhase) fail("transaction_read_after_write", 500);
            const parent = cleanPath(parentPath);
            const collection = String(collectionId || "");
            if (!/^[A-Za-z0-9_-]{1,150}$/.test(collection)) fail("invalid_collection_id", 400);
            // Fetch one beyond the supported snapshot size. The manager
            // transaction rejects the sentinel row instead of trusting a
            // potentially incomplete collection snapshot.
            const result = await request(documents + "/" + parent + ":runQuery", {
              structuredQuery: { from: [{ collectionId: collection }], limit: 501 },
              transaction
            });
            return (Array.isArray(result) ? result : []).filter(row => row && row.document).map(row => {
              const doc = row.document;
              const path = doc.name && doc.name.startsWith(resourcePrefix) ? doc.name.slice(resourcePrefix.length) : "";
              return { path, id: path.split("/").pop(), updateTime: doc.updateTime || null, data: fromFields(doc.fields) };
            });
          },
          create(path, data) {
            writePhase = true;
            const clean = cleanPath(path);
            writes.push({
              update: { name: documents + "/" + clean, fields: toFields(data) },
              currentDocument: { exists: false }
            });
          },
          replace(path, data, updateTime) {
            writePhase = true;
            const clean = cleanPath(path);
            if (!updateTime) fail("firestore_update_time_required", 400);
            writes.push({
              update: { name: documents + "/" + clean, fields: toFields(data) },
              currentDocument: { updateTime }
            });
          },
          delete(path, updateTime) {
            writePhase = true;
            const clean = cleanPath(path);
            if (!updateTime) fail("firestore_update_time_required", 400);
            writes.push({ delete: documents + "/" + clean, currentDocument: { updateTime } });
          }
        });

        try {
          const value = await work(context, { attempt });
          if (writes.length) await request(documents + ":commit", { writes, transaction });
          return value;
        } catch (error) {
          lastError = error;
          try {
            await request(documents + ":rollback", { transaction });
          } catch {}
          if (error && error.code === "firestore_transaction_conflict" && attempt < maxAttempts) continue;
          throw error;
        }
      }
      throw lastError || Object.assign(new Error("firestore_transaction_failed"), { code: "firestore_transaction_failed", status: 502 });
    }
  });
}
