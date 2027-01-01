(function () {
  "use strict";
  var context = window.KHUSHFA_FIREBASE;
  var session = window.KHUSHFA_WORKSPACE_SESSION;
  var root = document.getElementById("khEmployeeApp");
  if (!context || !session || session.role !== "employee" ||
      context.session !== session || !context.firestoreApi || !context.db || !root) return;

  // Employee saleRequests are denied by the currently deployed production rules.
  // Do not issue a query until the production-compatible request path is authorized.
  return;

  var api = context.firestoreApi;
  var panel = document.createElement("section");
  panel.dir = "rtl";
  panel.style.cssText = "background:#fff;border:1px solid #dce3eb;border-radius:12px;padding:14px;margin:14px 0";
  var heading = document.createElement("h2");
  heading.textContent = "طلباتي السابقة";
  heading.style.cssText = "font-size:17px;margin:0 0 10px";
  var refresh = document.createElement("button");
  refresh.type = "button";
  refresh.textContent = "تحديث الطلبات";
  refresh.style.cssText = "padding:8px 12px;border:0;border-radius:8px;background:#edf2f7;color:#17365d;font-weight:700";
  var status = document.createElement("p");
  status.setAttribute("role", "status");
  status.style.cssText = "font-size:13px;color:#64748b";
  var list = document.createElement("div");
  list.style.cssText = "display:grid;gap:8px";
  panel.append(heading, refresh, status, list);
  root.insertBefore(panel, root.querySelector("#khEmployeeCatalog"));

  function statusLabel(value) {
    return value === "pending" ? "بانتظار مراجعة المدير" :
      value === "rejected" ? "مرفوض" : "حالة غير معروفة";
  }
  function render(snapshot) {
    list.replaceChildren();
    var count = 0;
    snapshot.forEach(function (docSnap) {
      var data = docSnap.data();
      if (!data || data.createdBy !== session.uid ||
          !Array.isArray(data.lines) || !["pending", "rejected"].includes(data.status)) return;
      var card = document.createElement("article");
      card.style.cssText = "border:1px solid #e2e8f0;border-radius:9px;padding:10px";
      var title = document.createElement("strong");
      title.textContent = (data.kind === "wholesale" ? "طلب جملة" : "طلب مفرق") +
        " · " + statusLabel(data.status);
      var detail = document.createElement("p");
      detail.style.cssText = "margin:6px 0 0;color:#64748b;font-size:13px";
      detail.textContent = (data.customerName || "بدون اسم زبون") +
        " · عدد المواد: " + data.lines.length;
      card.append(title, detail);
      list.appendChild(card);
      count++;
    });
    status.textContent = count ? "عدد طلباتك المعروضة: " + count : "لا توجد طلبات سابقة.";
  }
  async function load() {
    refresh.disabled = true;
    status.textContent = "جارٍ تحميل طلباتك...";
    try {
      var ref = api.collection(context.db, "stores", session.workspaceId, "saleRequests");
      // Firestore rules require employees to constrain list reads to their own UID.
      var requestQuery = api.query(ref,
        api.where("createdBy", "==", session.uid),
        api.orderBy("createdAt", "desc"),
        api.limit(30));
      var snapshot = await api.getDocs(requestQuery);
      render(snapshot);
    } catch (_) {
      status.textContent = "تعذر تحميل سجل طلباتك حالياً.";
      list.replaceChildren();
    } finally {
      refresh.disabled = false;
    }
  }
  refresh.addEventListener("click", function () { void load(); });
  void load();
})();
