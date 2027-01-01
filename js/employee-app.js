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
})();
