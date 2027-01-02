(function (root) {
  "use strict";
  function esc(value) {
    return String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function money(value) {
    return Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  function round(value, places) {
    var scale = Math.pow(10, places);
    return Math.round((value + Number.EPSILON) * scale) / scale;
  }
  function render(target) {
    var context = root.KHUSHFA_FIREBASE;
    var module = root.KHUSHFA_STORES_PRODUCTION_PRICE_RECONCILIATION;
    if (!target || !context || !context.firestoreApi || !context.db || !context.managerSession ||
        !module || typeof module.createProductionSalePriceReconciliationService !== "function") return;
    var api = context.firestoreApi, db = context.db, session = context.managerSession;
    var service = module.createProductionSalePriceReconciliationService(api, db, session);
    var section = document.createElement("section");
    section.id = "khManagerPriceReconciliation";
    section.style.cssText = "background:#fff;border:1px solid #dce3eb;border-radius:12px;padding:14px;margin:14px 0";
    section.innerHTML =
      '<h2 style="font-size:17px;margin:0 0 8px">مراجعة تعديلات أسعار الفواتير</h2>' +
      '<p style="font-size:13px;color:#64748b;margin:0 0 10px">تُسجل تعديلات الموظف فوراً. راجع هنا أثرها على الإيرادات والأرباح الخاصة بالمدير.</p>' +
      '<p data-status role="status" style="font-size:13px;color:#64748b">جارٍ فحص الفواتير المعدلة...</p>' +
      '<div data-list style="display:grid;gap:9px"></div>' +
      '<p style="font-size:12px;color:#92400e;margin:10px 0 0">أرصدة حسابات العملاء لا تُعدّل هنا؛ بنية قواعد Firebase المنشورة لا تسمح حالياً بحفظ أرصدة أو قيود حسابية فيها.</p>';
    target.appendChild(section);
    var status = section.querySelector("[data-status]");
    var list = section.querySelector("[data-list]");
    var busy = false;

    async function load() {
      status.textContent = "جارٍ فحص الفواتير المعدلة...";
      try {
        var salesSnap = await api.getDocs(api.collection(db, "stores", session.storeId, "sales"));
        var rows = await Promise.all(salesSnap.docs.map(async function (saleDoc) {
          var header = saleDoc.data() || {};
          if (header.void === true) return null;
          var saleId = saleDoc.id;
          var auditPath = api.collection(db, "stores", session.storeId, "sales", saleId, "priceEdits");
          var auditSnap = await api.getDocs(auditPath);
          if (!auditSnap.docs.length) return null;
          var linePath = api.collection(db, "stores", session.storeId, "sales", saleId, "lines");
          var financePath = api.doc(db, "stores", session.storeId, "privateFinanceSales", saleId);
          var pair = await Promise.all([api.getDocs(linePath), api.getDoc(financePath)]);
          var financeSnap = pair[1];
          if (!financeSnap.exists()) {
            return { saleId: saleId, header: header, auditCount: auditSnap.docs.length,
              error: "سجل الأرباح الخاص غير موجود؛ لا يمكن إجراء التسوية." };
          }
          var finance = financeSnap.data() || {};
          var lines = pair[0].docs.map(function (lineDoc) { return lineDoc.data() || {}; });
          var revenue = round(lines.reduce(function (sum, line) {
            var q = Number(line.q), p = Number(line.p);
            if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(p) || p < 0) {
              throw new Error("invalid_store_sale_line");
            }
            return sum + round(q * p, 2);
          }, 0), 2);
          var cost = Number(finance.costOfGoods);
          if (!Number.isFinite(cost) || cost < 0) {
            return { saleId: saleId, header: header, auditCount: auditSnap.docs.length,
              error: "تكلفة البضاعة غير صالحة؛ أوقفنا التسوية لحماية الأرباح." };
          }
          var expectedProfit = round(revenue - cost, 4);
          var profitPending = round(Number(finance.revenue), 2) !== revenue ||
            round(Number(finance.grossProfit), 4) !== expectedProfit;
          var accountPending = !!header.customerKey;
          if (!profitPending && !accountPending) return null;
          return { saleId: saleId, header: header, auditCount: auditSnap.docs.length,
            revenue: revenue, cost: cost, profit: expectedProfit,
            profitPending: profitPending, accountPending: accountPending };
        }));
        rows = rows.filter(Boolean).sort(function (a, b) {
          return Number(b.header.ts || 0) - Number(a.header.ts || 0);
        });
        if (!rows.length) {
          list.innerHTML = '<p style="color:#64748b">لا توجد تسويات أرباح معلقة حالياً.</p>';
          status.textContent = "اكتمل فحص الفواتير.";
          return;
        }
        list.innerHTML = rows.map(function (row) {
          var title = row.header.no || row.saleId;
          var customer = row.header.cust || "زبون نقدي";
          var detail = row.error
            ? '<p style="color:#b45309;margin:6px 0">' + esc(row.error) + '</p>'
            : '<p style="font-size:13px;margin:6px 0">الإيراد الحالي: ' + money(row.revenue) +
              ' $ — الربح المحسوب: ' + money(row.profit) + ' $</p>' +
              (row.profitPending
                ? '<button type="button" data-reconcile="' + esc(row.saleId) +
                  '" style="padding:8px 11px;border:0;border-radius:8px;background:#17365d;color:#fff">تسوية الأرباح</button>'
                : '<span style="font-size:13px;color:#166534">الأرباح متسوية</span>') +
              (row.accountPending
                ? '<p style="font-size:12px;color:#92400e;margin:6px 0 0">الفاتورة مرتبطة بمفتاح عميل؛ يلزم دعم منفصل لتسوية رصيد الحساب.</p>'
                : '');
          return '<article style="border:1px solid #e2e8f0;border-radius:9px;padding:10px">' +
            '<b>فاتورة ' + esc(title) + '</b><div style="font-size:13px;color:#64748b">' +
            esc(customer) + ' — عدد تعديلات السعر: ' + row.auditCount + '</div>' + detail + '</article>';
        }).join("");
        status.textContent = rows.length + " فاتورة معدلة تحتاج مراجعة.";
      } catch (error) {
        status.textContent = "تعذر فحص تعديلات الأسعار: " + (error && (error.code || error.message) || "خطأ");
      }
    }

    section.addEventListener("click", async function (event) {
      var button = event.target.closest("button[data-reconcile]");
      if (!button || busy) return;
      busy = true;
      button.disabled = true;
      status.textContent = "جارٍ تسوية الإيرادات والأرباح...";
      try {
        var result = await service.reconcileSalePriceEdits({ saleId: button.getAttribute("data-reconcile") });
        var successMessage = "تمت تسوية أرباح الفاتورة. الإيراد: " + money(result.revenue) +
          " $، الربح: " + money(result.grossProfit) + " $.";
        await load();
        status.textContent = successMessage;
      } catch (error) {
        status.textContent = "لم تتم التسوية: " + (error && (error.code || error.message) || "خطأ");
        button.disabled = false;
      } finally {
        busy = false;
      }
    });
    load();
  }
  root.KHUSHFA_MANAGER_PRICE_RECONCILIATION = Object.freeze({ render: render });
})(window);
