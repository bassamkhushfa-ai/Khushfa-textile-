"use strict";

/*
 * Trusted workspace membership resolver.
 * This module is deliberately adapter-driven and has no Firebase or browser
 * side effects. The caller must fetch workspaces/{workspaceId}/members/{uid}
 * from Firestore Security Rules using the authenticated user's credentials.
 */
function resolveWorkspaceSession(input) {
  input = input || {};
  const uid = typeof input.uid === "string" ? input.uid.trim() : "";
  const workspaceId = typeof input.workspaceId === "string"
    ? input.workspaceId.trim()
    : "";
  const getMembership = input.getMembership;

  if (!uid) {
    return Object.freeze({ status: "unauthenticated", uid: null, workspaceId: null, role: null, active: false });
  }
  if (!workspaceId || typeof getMembership !== "function") {
    return Object.freeze({ status: "configuration-error", uid, workspaceId: workspaceId || null, role: null, active: false });
  }

  return Promise.resolve()
    .then(() => getMembership(workspaceId, uid))
    .then((membership) => {
      if (!membership || typeof membership !== "object") {
        return { status: "missing-membership", uid, workspaceId, role: null, active: false };
      }
      if (membership.active !== true) {
        return { status: "inactive-membership", uid, workspaceId, role: null, active: false };
      }
      if (membership.role !== "owner" && membership.role !== "employee") {
        return { status: "invalid-membership", uid, workspaceId, role: null, active: false };
      }
      return {
        status: "active",
        uid,
        workspaceId,
        role: membership.role,
        active: true
      };
    })
    .catch(() => ({
      status: "membership-unavailable",
      uid,
      workspaceId,
      role: null,
      active: false
    }));
}

function canAccess(session, capability) {
  if (!session || session.status !== "active" || session.active !== true) return false;
  if (capability === "app") return true;
  if (capability === "employee-sale-request") return session.role === "employee";
  if (capability === "financial-data" || capability === "employee-management" ||
      capability === "stock-audit" || capability === "approve-sale-request") {
    return session.role === "owner";
  }
  return false;
}

module.exports = { resolveWorkspaceSession, canAccess };
