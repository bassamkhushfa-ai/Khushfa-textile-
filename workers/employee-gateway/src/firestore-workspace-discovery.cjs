"use strict";

/*
 * Resolve the signed-in UID to a trusted workspace without accepting a
 * workspace ID from localStorage, URL parameters, or client profile fields.
 * Owners use their own active owner membership. Employees use the owner-
 * controlled workspaceLinks/{uid} document, then their exact membership.
 */
const { createFirestoreMembershipReader } = require("./firestore-workspace-membership.cjs");

function safeSegment(value, name) {
  if (typeof value !== "string" || !value.trim() || value.includes("/")) {
    throw new TypeError("invalid_" + name);
  }
  return value.trim();
}

function createFirestoreWorkspaceDiscovery({ db, doc, getDoc } = {}) {
  if (!db || typeof doc !== "function" || typeof getDoc !== "function") {
    throw new TypeError("firestore_workspace_discovery_not_configured");
  }
  const getMembership = createFirestoreMembershipReader({ db, doc, getDoc });

  return async function discover(uid) {
    let userId;
    try {
      userId = safeSegment(uid, "uid");
    } catch (_) {
      return Object.freeze({ status: "unauthenticated", uid: null, workspaceId: null, role: null, active: false });
    }

    try {
      const ownMembershipRef = doc(db, "workspaces", userId, "members", userId);
      const ownMembershipSnap = await getDoc(ownMembershipRef);
      if (ownMembershipSnap && typeof ownMembershipSnap.exists === "function" && ownMembershipSnap.exists()) {
        const data = ownMembershipSnap.data();
        if (!data || typeof data !== "object" || Array.isArray(data)) {
          return Object.freeze({ status: "invalid-membership", uid: userId, workspaceId: userId, role: null, active: false });
        }
        if (data.role !== "owner" || data.active !== true) {
          return Object.freeze({
            status: data.active === true ? "invalid-membership" : "inactive-membership",
            uid: userId, workspaceId: userId, role: null, active: false
          });
        }
        return Object.freeze({ status: "active", uid: userId, workspaceId: userId, role: "owner", active: true });
      }

      const linkRef = doc(db, "workspaceLinks", userId);
      const linkSnap = await getDoc(linkRef);
      if (!linkSnap || typeof linkSnap.exists !== "function" || !linkSnap.exists()) {
        return Object.freeze({ status: "missing-workspace-link", uid: userId, workspaceId: null, role: null, active: false });
      }
      const link = linkSnap.data();
      if (!link || typeof link !== "object" || Array.isArray(link) ||
          link.employeeUid !== userId ||
          typeof link.workspaceId !== "string" || !link.workspaceId.trim() ||
          link.workspaceId.includes("/") ||
          link.active !== true) {
        return Object.freeze({ status: "invalid-workspace-link", uid: userId, workspaceId: null, role: null, active: false });
      }

      const workspaceId = link.workspaceId.trim();
      const membership = await getMembership(workspaceId, userId);
      if (!membership || membership.role !== "employee" || membership.active !== true) {
        return Object.freeze({
          status: membership && membership.active !== true ? "inactive-membership" : "invalid-membership",
          uid: userId, workspaceId, role: null, active: false
        });
      }
      return Object.freeze({ status: "active", uid: userId, workspaceId, role: "employee", active: true });
    } catch (_) {
      return Object.freeze({ status: "workspace-discovery-unavailable", uid: userId, workspaceId: null, role: null, active: false });
    }
  };
}

module.exports = { createFirestoreWorkspaceDiscovery };
