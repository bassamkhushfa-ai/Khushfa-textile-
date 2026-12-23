/**
 * Client-side half of the owner online-only protocol.
 * This module never mutates local data before a server acknowledgement.
 * The UI adapter supplies sendOperation and applyCommittedResult.
 */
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

  const request = Object.freeze({
    idempotencyKey: String(idempotencyKey),
    operation,
    payload
  });

  let result;
  try {
    result = await sendOperation({ token, request });
  } catch (error) {
    if (typeof preserveDraft === "function") await preserveDraft(request, error);
    reject("server_commit_unavailable", 503);
  }

  if (!result || result.ok !== true || result.idempotencyKey !== request.idempotencyKey ||
      !result.receipt || typeof result.receipt !== "object") {
    if (typeof preserveDraft === "function") await preserveDraft(request, null);
    reject("invalid_server_acknowledgement", 502);
  }

  // This is the first point at which the app may change its local snapshot.
  await applyCommittedResult(result);
  return result.receipt;
}
