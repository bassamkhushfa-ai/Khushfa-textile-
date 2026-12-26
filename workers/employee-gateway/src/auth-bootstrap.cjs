"use strict";

/*
 * Framework-neutral auth bootstrap gate. It starts private app code only after
 * trusted workspace discovery succeeds, and invalidates stale async resolutions
 * when the account changes. This module is deliberately not wired to production
 * scripts yet; integration requires the separate startup/storage refactor.
 */
function createAuthBootstrap({
  subscribeAuth,
  discoverWorkspace,
  startApp,
  stopApp,
  onState
} = {}) {
  if (typeof subscribeAuth !== "function" ||
      typeof discoverWorkspace !== "function" ||
      typeof startApp !== "function" ||
      typeof stopApp !== "function") {
    throw new TypeError("auth_bootstrap_dependencies_required");
  }

  let generation = 0;
  let currentSession = null;
  let unsubscribe = null;
  let disposed = false;

  function publish(status, detail) {
    if (typeof onState === "function") onState(Object.freeze({ status, ...(detail || {}) }));
  }

  function stopCurrent() {
    currentSession = null;
    try { stopApp(); } catch (_) { /* fail closed even if teardown reports an error */ }
  }

  async function handleUser(user) {
    const ticket = ++generation;
    stopCurrent();

    if (!user || typeof user.uid !== "string" || !user.uid.trim() || user.uid.includes("/")) {
      publish("signed-out");
      return;
    }

    const uid = user.uid.trim();
    publish("checking", { uid });

    let resolved;
    try {
      resolved = await discoverWorkspace(uid);
    } catch (_) {
      if (ticket === generation && !disposed) publish("blocked", { uid, reason: "workspace-discovery-unavailable" });
      return;
    }

    if (disposed || ticket !== generation) return;

    if (!resolved || resolved.status !== "active" || resolved.active !== true ||
        resolved.uid !== uid ||
        typeof resolved.workspaceId !== "string" || !resolved.workspaceId.trim() ||
        resolved.workspaceId.includes("/") ||
        (resolved.role !== "owner" && resolved.role !== "employee") ||
        (resolved.role === "owner" && resolved.workspaceId !== uid)) {
      publish("blocked", { uid, reason: "invalid-or-inactive-membership" });
      return;
    }

    const session = Object.freeze({
      uid,
      workspaceId: resolved.workspaceId.trim(),
      role: resolved.role
    });

    try {
      await startApp(session);
      if (disposed || ticket !== generation) {
        stopCurrent();
        return;
      }
      currentSession = session;
      publish("authorized", { session });
    } catch (_) {
      if (ticket === generation && !disposed) {
        stopCurrent();
        publish("blocked", { uid, reason: "app-start-failed" });
      }
    }
  }

  function start() {
    if (disposed) throw new Error("auth_bootstrap_disposed");
    if (unsubscribe) return unsubscribe;
    publish("checking-auth");
    unsubscribe = subscribeAuth(user => { void handleUser(user); });
    return unsubscribe;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    generation++;
    stopCurrent();
    if (typeof unsubscribe === "function") {
      try { unsubscribe(); } catch (_) {}
    }
    unsubscribe = null;
    publish("disposed");
  }

  return Object.freeze({ start, dispose });
}

module.exports = { createAuthBootstrap };
