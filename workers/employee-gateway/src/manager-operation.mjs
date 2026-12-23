/**
 * Client-side half of the owner online-only protocol.
 * This module never mutates local data before a server acknowledgement.
 * The UI adapter supplies sendOperation and applyCommittedResult.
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

export async function commitOwnerOperation({
  enabled,
  online,
  idempotencyKey,
  operation,
  payload,
  getIdToken,
  sendOperation,
  applyCommittedResult,
  preserveDraft
}) {
  if (enabled !== true) reject("employee_gateway_disabled", 403);
  if (online !== true) reject("internet_connection_required", 503);
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(String(idempotencyKey || ""))) {
    reject("invalid_idempotency_key", 400);
  }
  if (typeof operation !== "string" || !operation || operation.length > 80) {
    reject("invalid_operation", 400);
  }
  if (typeof getIdToken !== "function" || typeof sendOperation !== "function" ||
      typeof applyCommittedResult !== "function") reject("operation_adapter_missing", 500);

  let token;
  try {
    token = await getIdToken();
  } catch {
    reject("manager_auth_unavailable", 503);
  }
  if (typeof token !== "string" || !token) reject("manager_auth_required", 401);

  const request = immutableJson({
    idempotencyKey: String(idempotencyKey),
    operation,
    payload
  });

  let result;
  try {
    result = await sendOperation({ token, request });
  } catch (error) {
    await preserveSafely(preserveDraft, request, error);
    reject("server_commit_unavailable", 503);
  }

  if (!result || result.ok !== true || result.idempotencyKey !== request.idempotencyKey ||
      !result.receipt || typeof result.receipt !== "object" ||
      result.receipt.status !== "committed" || result.receipt.operationId !== request.idempotencyKey) {
    await preserveSafely(preserveDraft, request, null);
    reject("invalid_server_acknowledgement", 502);
  }

  // The server has committed. If applying its receipt locally fails, retain the
  // exact request and receipt so an idempotent retry can safely reconcile state.
  try {
    await applyCommittedResult(result);
  } catch {
    await preserveSafely(preserveDraft, request, {
      code: "local_apply_failed",
      committedReceipt: result.receipt
    });
    reject("local_apply_failed", 503);
  }
  return result.receipt;
}
