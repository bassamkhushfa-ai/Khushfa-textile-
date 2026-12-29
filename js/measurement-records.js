/* Manager-only persistence for new measurement calculations in the existing stores namespace. */
(function(root) {
  "use strict";
  function context() {
    var fb = root.KHUSHFA_FIREBASE, session = fb && fb.session;
    if (!fb || !fb.db || !fb.firestoreApi || !session
      || session.role !== "owner" || !session.uid) {
      throw new Error("manager_measurement_workspace_required");
    }
    return { db: fb.db, api: fb.firestoreApi, session: session, storeId: session.uid };
  }
  function plainObject(value) { return value && typeof value === "object" && !Array.isArray(value); }
  function safeJsonPair(payload, result) {
    var encoded = JSON.stringify({ payload: payload, result: result });
    var bytes = typeof TextEncoder !== "undefined"
      ? new TextEncoder().encode(encoded).length
      : encodeURIComponent(encoded).replace(/%[0-9A-F]{2}|./g, "x").length;
    // Keep the complete Firestore document comfortably below its 1 MiB limit.
    if (!encoded || bytes > 700000) throw new Error("measurement_record_too_large");
    return JSON.parse(encoded);
  }
  async function save(record) {
    var c = context();
    if (!plainObject(record) || !["curtain", "roller"].includes(record.type)
      || !plainObject(record.payload) || !plainObject(record.result)) {
      throw new Error("invalid_measurement_record");
    }
    var title = String(record.title || "").trim().slice(0, 120);
    if (!title) throw new Error("measurement_title_required");
    var safe = safeJsonPair(record.payload, record.result);
    var api = c.api;
    var ref = api.doc(api.collection(c.db, "stores", c.storeId, "measurementRecords"));
    await api.setDoc(ref, {
      recordId: ref.id,
      ownerUid: c.session.uid,
      type: record.type,
      title: title,
      payload: safe.payload,
      result: safe.result,
      schemaVersion: 1,
      createdAt: api.serverTimestamp(),
      updatedAt: api.serverTimestamp()
    });
    return ref.id;
  }
  async function list() {
    var c = context(), api = c.api;
    var q = api.query(
      api.collection(c.db, "workspaces", c.session.workspaceId, "measurementRecords"),
      api.orderBy("updatedAt", "desc"),
      api.limit(50)
    );
    var snap = await api.getDocs(q);
    return snap.docs.map(function(item) {
      var data = item.data();
      return { id: item.id, type: data.type, title: data.title,
        result: data.result || {}, createdAt: data.createdAt || null,
        updatedAt: data.updatedAt || null, payload: data.payload || {} };
    });
  }
  root.KhushfaMeasurementRecords = Object.freeze({ save: save, list: list });
})(window);
