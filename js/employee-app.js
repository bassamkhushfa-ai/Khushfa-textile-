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
    '<section style="background:#fff;border:1px solid #dce3eb;border-radius:12px;padding:14px;margin:12px 0">' +
    '<h2 style="font-size:17px;margin:0 0 10px">طلب بيع جديد</h2>' +
    '<label style="display:block;margin:8px 0 4px">نوع البيع</label><select id="khEmployeeKind" style="width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px"><option value="retail">مفرق</option><option value="wholesale">جملة</option></select>' +
    '<label style="display:block;margin:8px 0 4px">اسم الزبون (اختياري)</label><input id="khEmployeeCustomer" maxlength="120" placeholder="اسم الزبون" style="box-sizing:border-box;width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px">' +
    '<p style="color:#64748b;font-size:13px;margin:10px 0">اختر المادة من القائمة لإضافتها، ثم أرسل الطلب إلى المدير للمراجعة.</p>' +
    '<div id="khEmployeeCart" style="display:grid;gap:8px"></div>' +
    '<button id="khEmployeeSubmit" type="button" disabled style="margin-top:12px;width:100%;padding:12px;border:0;border-radius:9px;background:#17365d;color:white;font-weight:700">إرسال طلب البيع للمدير</button>' +
    '<p id="khEmployeeRequestStatus" role="status" style="font-size:13px;color:#64748b"></p>' +
    '</section>' +
    '<h2 style="font-size:17px;margin:16px 0 10px">المواد المتاحة</h2>' +
    '<div id="khEmployeeCatalog" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px"></div>';
  appRoot.appendChild(root);

  // Production Firestore rules do not currently authorize employee catalog reads or sale requests.
  // Keep the saved-invoice price editor available, but fail closed for these unsupported paths.
  root.innerHTML =
    '<header style="background:#17365d;color:white;padding:20px;border-radius:14px;margin-bottom:16px">' +
      '<div style="font-size:12px;opacity:.8">KHUSHFA TEXTILE</div>' +
      '<h1 style="font-size:22px;margin:8px 0">واجهة الموظف</h1>' +
      '<p style="margin:0;opacity:.85">تعديل أسعار الفواتير المحفوظة متاح وفق الصلاحيات الحالية.</p>' +
    '</header>' +
    '<section role="status" style="background:#fff;border:1px solid #dce3eb;border-radius:12px;padding:16px;margin:12px 0">' +
      '<h2 style="font-size:17px;margin:0 0 8px">الكتالوج وطلبات البيع غير مفعّلين حالياً</h2>' +
      '<p style="margin:0;color:#64748b;line-height:1.8">قواعد Firestore المنشورة لا تسمح بعد بقراءة كتالوج الموظف أو إنشاء طلبات البيع. لذلك لم تُرسل الواجهة أي قراءة أو كتابة لهذين المسارين. ستُتاح الوظائف بعد اعتماد الصلاحيات واختبارها.</p>' +
    '</section>';
  return;

  var search = root.querySelector("#khEmployeeSearch");
  var status = root.querySelector("#khEmployeeStatus");
  var list = root.querySelector("#khEmployeeCatalog");
  var cartNode = root.querySelector("#khEmployeeCart");
  var submitButton = root.querySelector("#khEmployeeSubmit");
  var requestStatus = root.querySelector("#khEmployeeRequestStatus");
  var kindSelect = root.querySelector("#khEmployeeKind");
  var customerInput = root.querySelector("#khEmployeeCustomer");
  var rows = [];
  var cart = [];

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
      var add = document.createElement("button");
      add.type = "button";
      add.textContent = "إضافة إلى طلب البيع";
      add.style.cssText = "width:100%;margin-top:12px;padding:10px;border:0;border-radius:8px;background:#17365d;color:#fff;font-weight:700";
      add.addEventListener("click", function () { addRollToCart(row); });
      card.append(heading, details, quantity, prices, add);
      list.appendChild(card);
    });
  }


  function renderCart() {
    cartNode.replaceChildren();
    cart.forEach(function (line, index) {
      var item = document.createElement("div");
      item.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px;border:1px solid #e2e8f0;border-radius:8px;font-size:13px";
      var label = document.createElement("span");
      label.textContent = line.materialName + " · " + line.rollLabel + " · " + line.quantity + " م · " + money(line.salePrice);
      var remove = document.createElement("button");
      remove.type = "button"; remove.textContent = "حذف";
      remove.style.cssText = "border:0;border-radius:7px;padding:7px 10px;background:#f1f4f8;color:#8b3030";
      remove.addEventListener("click", function () { cart.splice(index, 1); renderCart(); });
      item.append(label, remove); cartNode.appendChild(item);
    });
    submitButton.disabled = cart.length === 0;
    submitButton.style.opacity = cart.length ? "1" : ".55";
  }

  function addRollToCart(row) {
    var quantityText = window.prompt("أدخل الكمية بالمتر:", "1");
    if (quantityText === null) return;
    var quantity = Number(String(quantityText).replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); }).replace(",", "."));
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > row.availableQuantity) {
      requestStatus.textContent = "الكمية غير صحيحة أو أكبر من المتاح في هذه اللفة.";
      return;
    }
    var defaultPrice = kindSelect.value === "wholesale" ? row.wholesalePrice : row.retailPrice;
    var priceText = window.prompt("سعر البيع للمتر بالدولار:", String(defaultPrice));
    if (priceText === null) return;
    var salePrice = Number(String(priceText).replace(",", "."));
    if (!Number.isFinite(salePrice) || salePrice <= 0) {
      requestStatus.textContent = "سعر البيع يجب أن يكون أكبر من صفر.";
      return;
    }
    cart.push({
      materialId: row.materialId, rollId: row.rollId, materialName: row.materialName,
      rollLabel: row.rollLabel, quantity: quantity, salePrice: salePrice
    });
    requestStatus.textContent = "أُضيفت المادة إلى الطلب. يمكنك تعديل السعر قبل الإرسال بإزالتها وإضافتها مجدداً.";
    renderCart();
  }

  submitButton.addEventListener("click", async function () {
    if (!cart.length || submitButton.disabled) return;
    submitButton.disabled = true;
    requestStatus.textContent = "جارٍ إرسال الطلب... لن يتغير المخزون قبل اعتماد المدير.";
    try {
      var api = context.firestoreApi;
      var requestId = "req_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
      var payload = {
        requestId: requestId,
        kind: kindSelect.value,
        createdAt: Date.now(),
        customerName: customerInput.value.trim(),
        createdBy: session.uid,
        status: "pending",
        lines: cart.map(function (line) {
          return { materialId: line.materialId, rollId: line.rollId, quantity: line.quantity, salePrice: line.salePrice };
        })
      };
      await api.setDoc(api.doc(context.db, "stores", session.workspaceId, "saleRequests", requestId), payload);
      cart = [];
      renderCart();
      requestStatus.textContent = "تم إرسال طلب البيع للمدير للمراجعة. لم تُخصم الكميات ولم تُنشأ فاتورة بعد.";
    } catch (error) {
      requestStatus.textContent = "تعذر إرسال الطلب. تحقق من اتصالك وصلاحية حساب الموظف ثم حاول مجدداً.";
      submitButton.disabled = cart.length === 0;
    }
  });

  search.addEventListener("input", render);

  async function loadCatalog() {
    var api = context.firestoreApi;
    var metaRef = api.doc(context.db, "stores", session.workspaceId, "employeeCatalogMeta", "current");
    var meta = await api.getDoc(metaRef);
    if (!meta.exists() || !meta.data().activeGenerationId || !/^[1-9][0-9]*$/.test(meta.data().activeGenerationId)) {
      rows = [];
      render();
      status.textContent = "لم ينشر المدير كتالوج المواد بعد.";
      return;
    }
    var generation = meta.data().activeGenerationId;
    var ref = api.collection(context.db, "stores", session.workspaceId,
      "employeeCatalogGenerations", generation, "rolls");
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
