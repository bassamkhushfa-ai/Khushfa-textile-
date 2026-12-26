(function () {
  "use strict";
  var session = window.KHUSHFA_WORKSPACE_SESSION;
  var context = window.KHUSHFA_FIREBASE;
  var appRoot = document.getElementById("khushfaApp");
  if (!session || session.role !== "owner" || session.uid !== session.workspaceId ||
      !context || context.session !== session || !context.db || !context.firestoreApi || !appRoot) return;

  var api = context.firestoreApi;
  var panel = document.createElement("section");
  panel.id = "khManagerSaleRequests";
  panel.dir = "rtl";
  panel.style.cssText = "margin:18px 0;padding:16px;background:#fff;border:1px solid #dce3eb;border-radius:12px";
  var heading = document.createElement("h2");
  heading.textContent = "طلبات بيع الموظفين";
  heading.style.cssText = "font-size:18px;margin:0 0 8px;color:#17365d";
  var intro = document.createElement("p");
  intro.textContent = "مراجعة الطلبات الواردة. الاعتماد وخصم المخزون غير متاحين بعد؛ يمكنك رفض الطلب فقط.";
  intro.style.cssText = "font-size:13px;color:#64748b;margin:0 0 12px";
  var status = document.createElement("p");
  status.setAttribute("role", "status");
  status.style.cssText = "font-size:13px;color:#64748b";
  var list = document.createElement("div");
  list.style.cssText = "display:grid;gap:10px";
  var refresh = document.createElement("button");
  refresh.type = "button";
  refresh.textContent = "تحديث الطلبات";
  refresh.style.cssText = "padding:10px 14px;border:0;border-radius:8px;background:#17365d;color:white;font-weight:700";
  panel.append(heading, intro, refresh, status, list);
  appRoot.prepend(panel);

  function el(tag, value) {
    var node = document.createElement(tag);
    node.textContent = value;
    return node;
  }
  function renderRequest(docSnap) {
    var data = docSnap.data();
    if (!data || data.status !== "pending" || data.createdBy === session.uid) return null;
    if (typeof data.requestId !== "string" || data.requestId !== docSnap.id ||
        !Array.isArray(data.lines) || data.lines.length < 1 || data.lines.length > 20) return null;
    var card = document.createElement("article");
    card.style.cssText = "padding:12px;border:1px solid #e2e8f0;border-radius:10px";
    var title = el("strong", (data.kind === "wholesale" ? "جملة" : "مفرق") + " · " + (data.customerName || "بدون اسم زبون"));
    var lines = document.createElement("ul");
    lines.style.cssText = "padding-inline-start:22px;margin:8px 0";
    data.lines.forEach(function (line) {
      if (!line || typeof line.materialId !== "string" || typeof line.rollId !== "string" ||
          !Number.isFinite(line.quantity) || !Number.isFinite(line.salePrice)) return;
      lines.appendChild(el("li", line.materialId + " / " + line.rollId + " — " + line.quantity + " م × " + line.salePrice + " $"));
    });
    var reject = document.createElement("button");
    reject.type = "button";
    reject.textContent = "رفض الطلب";
    reject.style.cssText = "padding:9px 12px;border:0;border-radius:8px;background:#f8e9e9;color:#8b3030;font-weight:700";
    reject.addEventListener("click", async function () {
      if (!window.confirm("هل تريد رفض طلب البيع؟ لن يتم تعديل المخزون.")) return;
      reject.disabled = true;
      try {
        await api.updateDoc(api.doc(context.db, "workspaces", session.workspaceId, "saleRequests", docSnap.id), {
          status: "rejected",
          reviewedBy: session.uid,
          reviewedAt: api.serverTimestamp()
        });
        status.textContent = "تم رفض الطلب.";
        await loadRequests();
      } catch (_) {
        status.textContent = "تعذر رفض الطلب. لم يتغير المخزون.";
        reject.disabled = false;
      }
    });
    card.append(title, lines, reject);
    return card;
  }

  async function loadRequests() {
    refresh.disabled = true;
    status.textContent = "جارٍ تحميل الطلبات...";
    list.replaceChildren();
    try {
      var ref = api.collection(context.db, "workspaces", session.workspaceId, "saleRequests");
      var snapshot = await api.getDocs(ref);
      var count = 0;
      snapshot.forEach(function (docSnap) {
        var card = renderRequest(docSnap);
        if (card) { list.appendChild(card); count++; }
      });
      status.textContent = count ? "الطلبات المعلقة: " + count : "لا توجد طلبات بيع معلقة.";
    } catch (_) {
      status.textContent = "تعذر تحميل الطلبات. تحقق من قواعد صلاحيات المدير.";
    } finally {
      refresh.disabled = false;
    }
  }
  refresh.addEventListener("click", function () { void loadRequests(); });
  void loadRequests();
})();
