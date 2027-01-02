(function () {
  "use strict";
  var session = window.KHUSHFA_WORKSPACE_SESSION;
  var context = window.KHUSHFA_FIREBASE;
  var appRoot = document.getElementById("khManagerTools") || document.getElementById("khushfaApp");
  var managerSession = context && context.managerSession;
  if (!session || session.role !== "owner" || session.uid !== session.workspaceId ||
      !context || context.session !== session || !context.db || !context.firestoreApi ||
      !managerSession || managerSession.role !== "manager" ||
      managerSession.emailVerified !== true || managerSession.uid !== session.uid ||
      managerSession.storeId !== session.uid || !appRoot) return;

  var storeId = managerSession.storeId;
  var api = context.firestoreApi;

  // Production Firestore rules currently deny saleRequests and employee catalog
  // paths. Keep this surface informational until a reviewed production-compatible
  // rules delta is available; do not issue reads, writes, or legacy catalog publishes.
  var compatibilityNotice = document.createElement("section");
  compatibilityNotice.id = "khManagerSaleRequests";
  compatibilityNotice.dir = "rtl";
  compatibilityNotice.style.cssText = "margin:18px 0;padding:16px;background:#fff;border:1px solid #dce3eb;border-radius:12px";
  var noticeHeading = document.createElement("h2");
  noticeHeading.textContent = "طلبات بيع الموظفين";
  noticeHeading.style.cssText = "font-size:18px;margin:0 0 8px;color:#17365d";
  var noticeText = document.createElement("p");
  noticeText.setAttribute("role", "status");
  noticeText.textContent = "هذه الوظيفة غير مفعّلة حالياً. قواعد Firestore المنشورة لا تسمح بعد بمسار طلبات البيع أو مسارات كتالوج الموظفين؛ لذلك لم تُرسل أي قراءة أو كتابة. ستُتاح بعد اعتماد واختبار توافق الصلاحيات.";
  noticeText.style.cssText = "font-size:13px;line-height:1.8;color:#64748b;margin:0";
  compatibilityNotice.append(noticeHeading, noticeText);
  appRoot.prepend(compatibilityNotice);
  return;

  // Catalog publishing is enabled only when the manager inventory/sync modules are present.
  if (window.KAPP && window.KhushfaEmployeeCatalogMapper && window.KHUSHFA_EMPLOYEE_CATALOG_PUBLISHER) {
  // Owner-only publication of a read-only employee catalog projection.
  // The legacy stock arrays are snapshotted only after the owner sync confirms
  // all canonical collections have completed their server-backed initial load.
  var catalogPanel = document.createElement("section");
  catalogPanel.id = "khEmployeeCatalogPublish";
  catalogPanel.dir = "rtl";
  catalogPanel.style.cssText = "margin:18px 0;padding:16px;background:#fff;border:1px solid #dce3eb;border-radius:12px";
  var catalogTitle = document.createElement("h2");
  catalogTitle.textContent = "كتالوج مواد الموظفين";
  catalogTitle.style.cssText = "font-size:18px;margin:0 0 8px;color:#17365d";
  var catalogIntro = document.createElement("p");
  catalogIntro.textContent = "ينشر أسماء المواد واللفات والكميات المتاحة وأسعار البيع فقط. لا ينشر أسعار الشراء أو الأرباح، ولا يغيّر المخزون أو الفواتير.";
  catalogIntro.style.cssText = "font-size:13px;color:#64748b;margin:0 0 12px";
  var catalogButton = document.createElement("button");
  catalogButton.type = "button";
  catalogButton.textContent = "نشر / تحديث كتالوج الموظفين";
  catalogButton.style.cssText = "padding:10px 14px;border:0;border-radius:8px;background:#17365d;color:white;font-weight:700";
  var catalogStatus = document.createElement("p");
  catalogStatus.setAttribute("role", "status");
  catalogStatus.style.cssText = "font-size:13px;color:#64748b;margin:10px 0 0";
  catalogPanel.append(catalogTitle, catalogIntro, catalogButton, catalogStatus);
  appRoot.prepend(catalogPanel);

  catalogButton.addEventListener("click", async function () {
    if (catalogButton.disabled) return;
    var currentSession = window.KHUSHFA_WORKSPACE_SESSION;
    if (!currentSession || currentSession !== session || currentSession.role !== "owner" ||
        currentSession.uid !== currentSession.workspaceId || !context || context.session !== currentSession) {
      catalogStatus.textContent = "تم إيقاف النشر لأن جلسة المدير لم تعد صالحة.";
      return;
    }
    var syncStatus = typeof window.KHUSHFA_SYNC_STATUS === "function"
      ? window.KHUSHFA_SYNC_STATUS()
      : null;
    if (!syncStatus || syncStatus.ready !== true || syncStatus.uid !== session.uid) {
      catalogStatus.textContent = "انتظر اكتمال تحميل ومزامنة بيانات المدير من السحابة، ثم أعد المحاولة.";
      return;
    }
    if (!window.KAPP || typeof window.KAPP.snap !== "function" ||
        !window.KhushfaEmployeeCatalogMapper ||
        !window.KHUSHFA_EMPLOYEE_CATALOG_PUBLISHER) {
      catalogStatus.textContent = "أدوات قراءة المخزون ونشر الكتالوج غير جاهزة. لم يتم إجراء أي تغيير.";
      return;
    }
    catalogButton.disabled = true;
    catalogStatus.textContent = "جارٍ فحص بيانات المخزون وبناء نسخة آمنة للموظف...";
    try {
      var snapshot = window.KAPP.snap();
      var projection = window.KhushfaEmployeeCatalogMapper.buildEmployeeCatalogProjection({
        materials: snapshot.stk,
        groups: snapshot.stkg,
        movements: snapshot.mov,
        sales: snapshot.sal
      }, { updatedAt: new Date() });
      if (projection.documents.length === 0 &&
          !window.confirm("لم يتم العثور على لفات صالحة للنشر. هل تريد نشر كتالوج فارغ لإخفاء المواد القديمة عن الموظفين؟")) {
        catalogStatus.textContent = "أُلغي النشر. بقي الكتالوج السابق كما هو.";
        return;
      }
      var result = await window.KHUSHFA_EMPLOYEE_CATALOG_PUBLISHER.publish({
        context: context,
        projection: projection
      });
      catalogStatus.textContent = "تم نشر الجيل " + result.generation +
        " بنجاح. عدد اللفات المنشورة: " + result.rowCount +
        ". لم يتغير المخزون أو أي فاتورة.";
    } catch (error) {
      var code = error && (error.code || error.message) || "unknown_error";
      var messages = {
        stock_audit_failed: "توقف النشر لأن تدقيق المخزون اكتشف سجلات غير سليمة. أصلح بيانات المخزون أولاً.",
        missing_sale_price: "توجد مادة بلا سعر بيع صالح؛ لم يُنشر أي جزء من الكتالوج.",
        invalid_warehouse: "توجد لفة برقم مستودع غير صالح؛ لم يُنشر أي جزء من الكتالوج.",
        employee_catalog_exceeds_atomic_publish_limit: "عدد اللفات أكبر من الحد الآمن للنشر الذري (399). لم يتم النشر.",
        verified_owner_session_required: "جلسة المدير غير صالحة؛ لم يتم النشر."
      };
      catalogStatus.textContent = messages[code] || ("تعذر النشر (" + code + "). لم يتم تغيير المخزون أو الفواتير.");
    } finally {
      catalogButton.disabled = false;
    }
  });
  }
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
    if (!data || data.status !== "pending" || data.createdBy === managerSession.uid) return null;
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
        await api.updateDoc(api.doc(context.db, "stores", storeId, "saleRequests", docSnap.id), {
          status: "rejected",
          reviewedBy: managerSession.uid,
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
      var ref = api.collection(context.db, "stores", storeId, "saleRequests");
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
