import { buildLegacyStockProjection } from "./legacy-stock.mjs";
import { requireFreshOwnerSyncLease, requireOnlineRequest } from "./online-mode.mjs";

function fail(code, status = 409) { throw Object.assign(new Error(code), { code, status }); }
function safeId(value, code) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) fail(code, 400);
  return id;
}
function unwrapCollection(documents) {
  const rows = [];
  for (const doc of documents) {
    if (!doc || !doc.data || doc.data.del === true) continue;
    if (typeof doc.data.u !== "number" || !Number.isFinite(doc.data.u) || typeof doc.data.d !== "string") fail("legacy_record_corrupt", 503);
    let record;
    try { record = JSON.parse(doc.data.d); } catch { fail("legacy_record_corrupt", 503); }
    if (!record || typeof record !== "object" || Array.isArray(record)) fail("legacy_record_corrupt", 503);
    rows.push(record);
  }
  return rows;
}

/** Returns an allowlisted employee catalog; never returns raw legacy records. */
export async function readEmployeeCatalog({ db, ownerUid, workspaceId, actorUid, now = Date.now(), maxLeaseAgeMs = 30000 }) {
  const owner = safeId(ownerUid, "owner_not_configured");
  const workspace = safeId(workspaceId, "workspace_not_configured");
  const actor = safeId(actorUid, "invalid_actor");
  return db.runTransaction(async tx => {
    const member = await tx.get("workspaces/" + workspace + "/members/" + actor);
    if (!member.exists || member.data.role !== "employee" || member.data.active !== true) fail("employee_inactive", 403);
    const settingsPath = "users/" + owner + "/employeeGateway/settings";
    const settings = await tx.get(settingsPath);
    if (!settings.exists || !settings.data) fail("employee_gateway_not_configured", 503);
    const stockRevision = Number(settings.data.stockRevision);
    if (!Number.isSafeInteger(stockRevision) || stockRevision < 0) fail("stock_revision_missing", 503);
    requireOnlineRequest({ requestOnline: true, ownerOnlineOnly: settings.data.onlineOnly === true });
    requireFreshOwnerSyncLease({
      enabled: settings.data.employeeGatewayEnabled === true,
      ownerDeviceOnline: settings.data.ownerDeviceOnline === true,
      lastSuccessfulSyncAt: Number(settings.data.lastSuccessfulSyncAt),
      now: Number(now), maxAgeMs: maxLeaseAgeMs,
      pendingWrites: Number(settings.data.pendingWrites)
    });
    const parent = "users/" + owner;
    const [stockDocs, movementDocs, saleDocs] = await Promise.all([
      tx.list(parent, "stk"), tx.list(parent, "mov"), tx.list(parent, "sal")
    ]);
    const materials = unwrapCollection(stockDocs);
    const projection = buildLegacyStockProjection({
      stk: materials, mov: unwrapCollection(movementDocs), sal: unwrapCollection(saleDocs)
    });
    if (projection.diagnostics.negativeBalanceCount) fail("legacy_stock_has_negative_balances", 409);
    const rollsByItem = new Map();
    for (const roll of projection.rolls) {
      if (!rollsByItem.has(roll.itemId)) rollsByItem.set(roll.itemId, []);
      rollsByItem.get(roll.itemId).push({
        rollId: roll.rollId, warehouse: roll.warehouse,
        name: roll.name, quantity: roll.quantity
      });
    }
    const items = materials.filter(item => item && !item.external && item.id != null).map(item => ({
      id: String(item.id),
      name: String(item.name || ""),
      num: String(item.num || ""),
      ws: item.ws == null ? "" : String(item.ws),
      rt: item.rt == null ? "" : String(item.rt),
      quantity: projection.stockByItem[String(item.id)] || 0,
      rolls: rollsByItem.get(String(item.id)) || []
    })).filter(item => item.rolls.length > 0);
    return { items, stockRevision };
  });
}
