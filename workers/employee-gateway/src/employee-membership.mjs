function fail(code, status = 400) {
  throw Object.assign(new Error(code), { code, status });
}
function safeSegment(value, code) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) fail(code, 400);
  return id;
}

/**
 * Owner-only employee membership administration.
 * The caller must pass the UID obtained from a verified Firebase ID token;
 * the employee role is fixed here and can never be selected by the client.
 */
export async function setEmployeeMembership({ db, ownerUid, actorUid, workspaceId, employeeUid, active, now = Date.now() }) {
  const owner = safeSegment(ownerUid, "owner_not_configured");
  const actor = safeSegment(actorUid, "invalid_actor");
  const workspace = safeSegment(workspaceId, "workspace_not_configured");
  const employee = safeSegment(employeeUid, "invalid_employee_uid");
  if (actor !== owner) fail("manager_owner_required", 403);
  if (employee === owner) fail("cannot_change_owner_membership", 400);
  if (typeof active !== "boolean") fail("invalid_employee_status", 400);
  if (!Number.isSafeInteger(now) || now < 0) fail("invalid_server_time", 500);

  const path = "workspaces/" + workspace + "/members/" + employee;
  return db.runTransaction(async tx => {
    const current = await tx.get(path);
    if (!active && !current.exists) fail("employee_not_found", 404);
    if (current.exists && current.data.role !== "employee") fail("membership_role_conflict", 409);
    const record = {
      uid: employee,
      role: "employee",
      active,
      createdAt: current.exists && Number.isSafeInteger(current.data.createdAt) ? current.data.createdAt : now,
      updatedAt: now
    };
    if (current.exists) tx.replace(path, record, current.updateTime);
    else tx.create(path, record);
    return { uid: employee, role: "employee", active };
  });
}
