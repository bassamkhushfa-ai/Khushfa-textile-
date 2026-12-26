"use strict";

/*
 * Read-only Firestore adapter for trusted workspace membership.
 * Firebase SDK functions are injected so this module can be tested without
 * network access and without coupling the legacy sync bootstrap to Firebase.
 */
const { resolveWorkspaceSession } = require("./workspace-auth.cjs");

function requiredSegment(value, name) {
  if (typeof value !== "string" || !value.trim() || value.includes("/")) {
    throw new TypeError("invalid_" + name);
  }
  return value.trim();
}

function createFirestoreMembershipReader({ db, doc, getDoc } = {}) {
  if (!db || typeof doc !== "function" || typeof getDoc !== "function") {
    throw new TypeError("firestore_membership_adapter_not_configured");
  }

  return async function getMembership(workspaceId, uid) {
    const workspace = requiredSegment(workspaceId, "workspace_id");
    const user = requiredSegment(uid, "uid");
    const reference = doc(db, "workspaces", workspace, "members", user);
    const snapshot = await getDoc(reference);

    if (!snapshot || typeof snapshot.exists !== "function" || !snapshot.exists()) {
      return null;
    }

    const data = snapshot.data();
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;

    // Only authorization fields cross this boundary. Never expose email,
    // profile fields, or arbitrary membership document properties.
    return {
      role: data.role,
      active: data.active
    };
  };
}

function createFirestoreWorkspaceSessionResolver(dependencies) {
  const getMembership = createFirestoreMembershipReader(dependencies);
  return function resolve(uid, workspaceId) {
    return resolveWorkspaceSession({ uid, workspaceId, getMembership });
  };
}

module.exports = {
  createFirestoreMembershipReader,
  createFirestoreWorkspaceSessionResolver
};
