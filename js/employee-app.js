(function () {
  "use strict";

  var context = window.KHUSHFA_FIREBASE;
  var session = window.KHUSHFA_WORKSPACE_SESSION;
  var appRoot = document.getElementById("khushfaApp");
  if (!context || !session || session.role !== "employee" ||
      context.session !== session || !session.uid || !session.workspaceId ||
      !context.firestoreApi || !context.db || !appRoot) {
    throw new Error("employee_session_not_verified");
  }

  // Keep the legacy manager markup inert. This module never reads localStorage,
  // never starts the legacy sync writer, and never writes business documents.
  Array.from(appRoot.children).forEach(function (child) {
    child.hidden = true;
  });

  var root = document.createElement("section");
  root.id = "khEmployeeApp";
  root.dir = "rtl";
  root.style.cssText = "max-width:980px;margin:0 auto;padding:18px 12px;color:#172b4d";
  root.innerHTML =
    '<header style="background:#17365d;color:white;padding:20px;border-radius:14px;margin-bottom:16px">' +
      '<div style="font-size:12px;opacity:.8">KHUSHFA TEXTILE</div>' +
      '<h1 style="font-size:22px;margin:8px 0">واجهة الموظف</h1>' +
      '<p style="margin:0;opacity:.85">عرض المواد المتاحة وأسعار البيع فقط</p>' +
    '</header>' +
    '<label for="khEmployeeSearch" style="display:block;font-weight:700;margin:12px 0 6px">بحث عن مادة</label>' +
    '<input id="khEmployeeSearch" type="search" placeholder="اكتب اسم المادة أو المجموعة..." ' +
      'style="box-sizing:border-box;width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font:inherit">' +
    '<p id="khEmployeeStatus" role="status" style="color:#64748b;padding:12px 2px">جارٍ تحميل كتالوج المواد المصرح به...</p>' +
    '<div id="khEmployeeCatalog" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px"></div>';
  appRoot.appendChild(root);

  var search = root.querySelector("#khEmployeeSearch");
  var status = root.querySelector("#khEmployeeStatus");
  var list = root.querySelector("#khEmployeeCatalog");
  var rows = [];

  function validRow(data, id) {
    return data && data.catalogId === id &&
      typeof data.materialId === "string" && typeof data.materialName === "string" &&
      typeof data.rollId === "string" && typeof data.rollLabel === "string" &&
      typeof data.groupName === "string" &&
      typeof data.availableQuantity === "number" && Number.isFinite(data.availableQuantity) &&
      data.availableQuantity >= 0 && data.unit === "m" &&
      [1, 2, 3].includes(data.warehouseNumber) &&
      typeof data.wholesalePrice === "number" && Number.isFinite(data.wholesalePrice) && data.wholesalePrice > 0 &&
      typeof data.retailPrice === "number" && Number.isFinite(data.retailPrice) && data.retailPrice > 0 &&
      data.active === true;
  }

  function money(value) {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value) + " $";
  }

  function render() {
    var term = search.value.trim().toLocaleLowerCase();
    var filtered = rows.filter(function (row) {
      return [row.materialName, row.groupName, row.materialNumber, row.rollLabel]
        .join(" ").toLocaleLowerCase().includes(term);
    });
    list.replaceChildren();
    if (!filtered.length) {
      status.textContent = rows.length ? "لا توجد مواد مطابقة للبحث." : "لا توجد مواد متاحة للعرض حالياً.";
      return;
    }
    status.textContent = "عدد اللفات المتاحة: " + filtered.length;
    filtered.forEach(function (row) {
      var card = document.createElement("article");
      card.style.cssText = "background:#fff;border:1px solid #dce3eb;border-radius:12px;padding:14px;box-shadow:0 2px 8px #172b4d0b";
      var heading = document.createElement("h2");
      heading.textContent = row.materialName;
      heading.style.cssText = "font-size:17px;margin:0 0 8px";
      var details = document.createElement("p");
      details.textContent = [row.groupName, row.materialNumber, row.rollLabel].filter(Boolean).join(" · ");
      details.style.cssText = "color:#64748b;margin:0 0 8px;font-size:13px";
      var quantity = document.createElement("p");
      quantity.textContent = "المتاح: " + row.availableQuantity + " متر · المستودع " + row.warehouseNumber;
      quantity.style.margin = "0 0 8px";
      var prices = document.createElement("p");
      prices.textContent = "جملة: " + money(row.wholesalePrice) + " · مفرق: " + money(row.retailPrice);
      prices.style.cssText = "margin:0;color:#17365d;font-weight:700;font-size:13px";
      card.append(heading, details, quantity, prices);
      list.appendChild(card);
    });
  }

  search.addEventListener("input", render);

  async function loadCatalog() {
    var api = context.firestoreApi;
    var ref = api.collection(context.db, "workspaces", session.workspaceId, "employeeCatalog");
    var snapshot = await api.getDocs(ref);
    rows = [];
    snapshot.forEach(function (doc) {
      var data = doc.data();
      if (validRow(data, doc.id)) rows.push({
        catalogId: data.catalogId,
        materialId: data.materialId,
        materialName: data.materialName,
        groupName: data.groupName,
        materialNumber: data.materialNumber || "",
        rollId: data.rollId,
        rollLabel: data.rollLabel,
        availableQuantity: data.availableQuantity,
        warehouseNumber: data.warehouseNumber,
        wholesalePrice: data.wholesalePrice,
        retailPrice: data.retailPrice
      });
    });
    rows.sort(function (a, b) {
      return a.materialName.localeCompare(b.materialName, "ar") ||
        a.rollLabel.localeCompare(b.rollLabel, "ar");
    });
    render();
  }

  loadCatalog().catch(function () {
    rows = [];
    list.replaceChildren();
    status.textContent = "كتالوج الموظف غير متاح حالياً. لم يتم فتح بيانات المدير أو تحميل أي بيانات مالية. يلزم تفعيل قواعد القراءة الآمنة من المدير أولاً.";
  });
})();
