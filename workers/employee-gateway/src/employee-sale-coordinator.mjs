/**
 * Employee cash-sale commit coordinator.
 * The caller must pass an immutable, already validated gateway payload.
 * No application state is changed until the gateway returns a committed receipt.
 */
function immutableJson(value) {
  let copy;
  try { copy = JSON.parse(JSON.stringify(value)); } catch { reject("invalid_operation_payload", 400); }
  const freeze = item => {
    if (!item || typeof item !== "object" || Object.isFrozen(item)) return item;
    Object.keys(item).forEach(key => freeze(item[key]));
    return Object.freeze(item);
  };
  return freeze(copy);
}
async function preserveSafely(preserveDraft, request, cause) {
  if (typeof preserveDraft !== "function") return;
  try { await preserveDraft(request, cause); } catch { /* Keep the original commit failure authoritative. */ }
}

function reject(code, status = 409) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  throw error;
}

export async function commitEmployeeCashSale({
  enabled,
  online,
  sale,
  getIdToken,
  sendSale,
  applyCommittedReceipt,
  preserveDraft
}) {
  if (enabled !== true) reject("employee_gateway_disabled", 403);
  if (online !== true) reject("internet_connection_required", 503);
  if (!sale || typeof sale !== "object" || Array.isArray(sale)) reject("employee_sale_required", 400);
  const idempotencyKey = String(sale.idempotencyKey || "");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(idempotencyKey)) reject("invalid_idempotency_key", 400);
  if (typeof getIdToken !== "function" || typeof sendSale !== "function" ||
      typeof applyCommittedReceipt !== "function") reject("employee_sale_adapter_missing", 500);

  const request = immutableJson(sale);
  let token;
  try {
    token = await getIdToken();
  } catch {
    reject("employee_auth_unavailable", 503);
  }
  if (typeof token !== "string" || !token) reject("employee_auth_required", 401);

  let result;
  try {
    result = await sendSale({ token, sale: request });
  } catch (error) {
    await preserveSafely(preserveDraft, request, error);
    reject("server_commit_unavailable", 503);
  }

  if (!result || result.ok !== true || result.idempotencyKey !== idempotencyKey ||
      !result.receipt || result.receipt.status !== "committed" ||
      result.receipt.operationId !== idempotencyKey) {
    await preserveSafely(preserveDraft, request, null);
    reject("invalid_server_acknowledgement", 502);
  }

  // The server has committed. If applying its receipt locally fails, retain the
  // exact request and receipt so an idempotent retry can safely reconcile state.
  try {
    await applyCommittedReceipt(result.receipt);
  } catch {
    await preserveSafely(preserveDraft, request, {
      code: "local_apply_failed",
      committedReceipt: result.receipt
    });
    reject("local_apply_failed", 503);
  }
  return result.receipt;
}
