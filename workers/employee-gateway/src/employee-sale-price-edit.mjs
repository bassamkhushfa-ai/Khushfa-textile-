import { nextStockRevision, requireOnlineRequest, requireTrustedOwnerSyncLease } from "./online-mode.mjs";

function fail(code, status = 409) { throw Object.assign(new Error(code), { code, status }); }
function safeId(value, code) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) fail(code, 400);
  return id;
}
function amount(value, code) {
  const n = Number(String(value == null ? "" : value).trim());
  if (!Number.isFinite(n) || n <= 0) fail(code, 400);
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function stable(value) {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
async function fingerprint(value) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stable(value))));
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function unwrapSale(document) {
  if (!document || !document.exists || !document.data || document.data.del === true ||
      typeof document.data.d !== "string") fail("sale_not_found", 404);
  let sale;
  try { sale = JSON.parse(document.data.d); } catch { fail("legacy_record_corrupt", 503); }
  if (!sale || typeof sale !== "object" || Array.isArray(sale) || !Array.isArray(sale.lines) ||
      !sale.lines.length || sale.type || sale.void === true) fail("sale_not_editable", 409);
  return sale;
}

/**
 * Employee-only price edit. The client can submit line indexes and new prices
 * only; the transaction reads the authoritative invoice and preserves every
 * other field. Sale and customer-credit balance therefore change atomically.
 */
export async function editEmployeeSalePrices({
  db, ownerUid, workspaceId, actorUid, operationId, saleId, edits,
  now = Date.now(), maxLeaseAgeMs = 30000
}) {
  const owner = safeId(ownerUid, "owner_not_configured");
  const workspace = safeId(workspaceId, "workspace_not_configured");
  const actor = safeId(actorUid, "invalid_actor");
  const opId = safeId(operationId, "invalid_idempotency_key");
  const id = safeId(saleId, "invalid_sale_id");
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > 4) fail("invalid_price_edits", 400);
  const normalizedEdits = edits.map(edit => {
    if (!edit || typeof edit !== "object" || Array.isArray(edit) ||
        !Number.isSafeInteger(edit.lineIndex) || edit.lineIndex < 0) fail("invalid_price_edit", 400);
    return { lineIndex: edit.lineIndex, newPrice: amount(edit.newPrice, "invalid_unit_price") };
  });
  if (new Set(normalizedEdits.map(edit => edit.lineIndex)).size !== normalizedEdits.length) fail("duplicate_price_edit", 400);
  const request = { saleId: id, edits: normalizedEdits };
  const payloadHash = await fingerprint(request);

  return db.runTransaction(async tx => {
    const member = await tx.get("workspaces/" + workspace + "/members/" + actor);
    if (!member.exists || member.data.role !== "employee" || member.data.active !== true) fail("employee_inactive", 403);

    const operationPath = "users/" + owner + "/employeeOperations/" + opId;
    const prior = await tx.get(operationPath);
    if (prior.exists) {
      if (prior.data.actorUid !== actor || prior.data.payloadHash !== payloadHash) fail("idempotency_key_reused", 409);
      return prior.data.safeReceipt;
    }

    const settingsPath = "users/" + owner + "/employeeGateway/settings";
    const settings = await tx.get(settingsPath);
    if (!settings.exists || settings.data.employeeGatewayEnabled !== true) fail("employee_gateway_disabled", 403);
    requireOnlineRequest({ requestOnline: true, ownerOnlineOnly: settings.data.onlineOnly === true });
    const revision = settings.data.stockRevision;
    if (!Number.isSafeInteger(revision) || revision < 0) fail("stock_revision_missing", 503);
    const lease = await tx.get("employeeGatewayLeases/" + owner);
    requireTrustedOwnerSyncLease({
      ownerUid: owner, settings: settings.data,
      lease: lease.exists ? lease.data : null,
      now: Number(now), maxAgeMs: maxLeaseAgeMs
    });

    const salePath = "users/" + owner + "/sal/" + id;
    const currentDoc = await tx.get(salePath);
    const original = unwrapSale(currentDoc);
    if (normalizedEdits.some(edit => edit.lineIndex >= original.lines.length)) fail("price_edit_line_missing", 400);

    const updated = structuredClone(original);
    const audit = [];
    for (const edit of normalizedEdits) {
      const line = updated.lines[edit.lineIndex];
      const oldPrice = amount(line.p, "saved_sale_price_invalid");
      if (Math.abs(oldPrice - edit.newPrice) < 0.0001) continue;
      line.p = String(edit.newPrice);
      audit.push({
        lineIndex: edit.lineIndex,
        item: String(line.name || "مادة"),
        oldPrice: String(oldPrice),
        newPrice: String(edit.newPrice),
        at: Number(now),
        actorUid: actor
      });
    }
    if (!audit.length) fail("no_price_change", 400);
    updated.priceEdits = (Array.isArray(original.priceEdits) ? original.priceEdits : []).concat(audit);

    const nextRevision = nextStockRevision(revision);
    const safeReceipt = {
      operationId: opId, saleId: id, revision: nextRevision,
      changedLineCount: audit.length, status: "committed"
    };
    tx.replace(salePath, {
      u: Number(now), del: false, d: JSON.stringify(updated)
    }, currentDoc.updateTime);
    tx.replace(settingsPath, { ...settings.data, stockRevision: nextRevision }, settings.updateTime);
    tx.create(operationPath, {
      operationId: opId, actorUid: actor, payloadHash, safeReceipt, createdAt: Number(now)
    });
    return safeReceipt;
  });
}
