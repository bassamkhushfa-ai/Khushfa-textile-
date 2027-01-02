(function (root) {
  "use strict";
  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function money(value) {
    return (Number(value) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  function dateLabel(value) {
    var date = value && typeof value.toDate === "function" ? value.toDate()
      : value instanceof Date ? value : new Date(value && value.seconds ? value.seconds * 1000 : value || 0);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ar");
  }
  function createEditId() {
    return "edit_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 9);
  }

  async function start() {
    var context = root.KHUSHFA_FIREBASE;
    var session = root.KHUSHFA_STORE_EMPLOYEE_SESSION;
    var module = root.KHUSHFA_STORES_SALE_PRICE_EDIT;
    var app = document.getElementById("khEmployeeApp");
    if (!app || !context || !context.firestoreApi || !context.db || !session ||
        session.role !== "employee" || !session.storeId || session.emailVerified !== true ||
        !module || typeof module.createProductionStoresSalePriceEditService !== "function") {
      throw new Error("employee_invoice_price_edit_context_missing");
    }
    var api = context.firestoreApi;
    var service = module.createProductionStoresSalePriceEditService(api, context.db, session);
    var section = document.createElement("section");
    section.id = "khEmployeeInvoicePrices";
    section.style.cssText = "background:#fff;border:1px solid #dce3eb;border-radius:12px;padding:14px;margin:14px 0";
    section.innerHTML =
      '<h2 style="font-size:17px;margin:0 0 8px">فواتير المبيعات المحفوظة</h2>' +
      '<p style="font-size:13px;color:#64748b;margin:0 0 10px">يمكنك تعديل سعر السطر في الفاتورة المعتمدة. يُسجل التعديل فوراً، ثم يراجع المدير أثره على الأرباح. لا تظهر هنا أسعار الشراء أو الأرباح.</p>' +
      '<p id="khEmployeeInvoicesStatus" role="status" style="font-size:13px;color:#64748b">جارٍ تحميل الفواتير...</p>' +
      '<div id="khEmployeeInvoicesList" style="display:grid;gap:10px"></div>';
    app.appendChild(section);
    var status = section.querySelector("#khEmployeeInvoicesStatus");
    var list = section.querySelector("#khEmployeeInvoicesList");
    var sales = [];
    var activeEdit = null;
    var busy = false;

    function effective(line, sale) {
      var override = sale.priceOverrides && sale.priceOverrides[line.lineId];
      return override && Number.isFinite(Number(override.salePrice))
        ? Number(override.salePrice) : Number(line.salePrice);
    }
    function render() {
      if (!sales.length) {
        list.innerHTML = '<p style="color:#64748b">لا توجد فواتير محفوظة.</p>';
        return;
      }
      list.innerHTML = sales.map(function (sale) {
        var saleId = sale.saleId || sale.id;
        var lines = Array.isArray(sale.lines) ? sale.lines : [];
        var lineHtml = lines.map(function (line, index) {
          var price = effective(line, sale);
          var override = sale.priceOverrides && sale.priceOverrides[line.lineId];
          var total = override && Number.isFinite(Number(override.lineTotal))
            ? Number(override.lineTotal) : Number(line.lineTotal);
          var editing = activeEdit && activeEdit.saleId === saleId && activeEdit.lineIndex === index;
          return '<div style="border-top:1px solid #edf1f5;padding:8px 0">' +
            '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
              '<span>المادة: ' + escapeHtml(line.materialId) + ' — الرول: ' + escapeHtml(line.rollId) + '</span>' +
              '<span>الكمية: ' + money(line.quantity) + ' م</span></div>' +
            '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:4px">' +
              '<span>سعر المتر: ' + money(price) + ' $</span><span>الإجمالي: ' + money(total) + ' $</span></div>' +
            (sale.status === "posted" && editing
              ? '<div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin-top:8px">' +
                '<label style="flex:1;min-width:120px">السعر الجديد ($/م)<input data-kh-new-price type="number" min="0.0001" step="0.0001" value="' + escapeHtml(price) + '" style="box-sizing:border-box;width:100%;padding:9px;border:1px solid #cbd5e1;border-radius:8px"></label>' +
                '<button type="button" data-kh-save="' + index + '" data-sale="' + escapeHtml(saleId) + '" style="padding:9px 12px;border:0;border-radius:8px;background:#17365d;color:white">حفظ السعر</button>' +
                '<button type="button" data-kh-cancel style="padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;background:white">إلغاء</button></div>'
              : sale.status === "posted"
                ? '<button type="button" data-kh-edit="' + index + '" data-sale="' + escapeHtml(saleId) + '" style="margin-top:7px;padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc">تعديل السعر</button>'
                : '') +
            '</div>';
        }).join("");
        return '<article style="border:1px solid #dce3eb;border-radius:10px;padding:11px">' +
          '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>' + escapeHtml(saleId) +
          '</b><span>' + (sale.status === "void" ? "ملغاة" : "معتمدة") + '</span></div>' +
          '<div style="font-size:13px;color:#64748b;margin:4px 0">' +
          (sale.kind === "wholesale" ? "جملة" : "مفرق") + ' — ' + escapeHtml(sale.customerName || "زبون نقدي") +
          ' — ' + dateLabel(sale.createdAt) + '</div>' +
          '<b>إجمالي الفاتورة: ' + money(sale.total) + ' $</b>' +
          (sale.customerAccountId ? '<div style="font-size:13px;color:#64748b">المتبقي على الحساب: ' + money(sale.outstandingAmount) + ' $</div>' : '') +
          lineHtml + '</article>';
      }).join("");
    }

    async function load() {
      status.textContent = "جارٍ تحميل الفواتير...";
      try {
        var salesSnapshot = await api.getDocs(api.collection(context.db, "stores", session.storeId, "sales"));
        var loaded = await Promise.all(salesSnapshot.docs.map(async function (entry) {
          var header = entry.data() || {};
          var saleId = entry.id;
          var lineSnapshot = await api.getDocs(api.collection(
            context.db, "stores", session.storeId, "sales", saleId, "lines"
          ));
          var lineRows = lineSnapshot.docs.map(function (lineDoc) {
            var raw = lineDoc.data() || {};
            var quantity = Number(raw.q);
            var price = Number(raw.p);
            if (!Number.isFinite(quantity) || quantity <= 0 ||
                !Number.isFinite(price) || price < 0) {
              throw new Error("invalid_store_sale_line");
            }
            return {
              lineId: lineDoc.id,
              materialId: raw.mid == null ? "" : String(raw.mid),
              rollId: raw.rid == null ? "" : String(raw.rid),
              quantity: quantity,
              salePrice: price,
              lineTotal: Math.round((quantity * price + Number.EPSILON) * 100) / 100
            };
          }).sort(function (a, b) {
            return a.lineId.localeCompare(b.lineId, undefined, { numeric: true });
          });
          var total = Math.round((lineRows.reduce(function (sum, line) {
            return sum + line.lineTotal;
          }, 0) + Number.EPSILON) * 100) / 100;
          return {
            id: saleId,
            saleId: saleId,
            status: header.void === true ? "void" : "posted",
            kind: String(header.kind || header.type || "retail"),
            customerName: String(header.cust || ""),
            createdAt: Number(header.ts || 0),
            currency: String(header.currency || "USD"),
            discount: Number(header.disc || 0),
            total: total,
            netTotal: Math.round((total - Number(header.disc || 0) + Number.EPSILON) * 100) / 100,
            lines: lineRows
          };
        }));
        sales = loaded.filter(function (sale) {
          return sale.status === "posted" || sale.status === "void";
        }).sort(function (a, b) {
          return b.createdAt - a.createdAt;
        }).slice(0, 50);
        status.textContent = sales.length
          ? "الفواتير المعتمدة ظاهرة أدناه. تعديلات الأسعار تُسجل للمراجعة المالية من المدير."
          : "لا توجد فواتير محفوظة.";
        render();
      } catch (error) {
        status.textContent = "تعذر تحميل الفواتير: " + (error && (error.code || error.message) || "خطأ");
      }
    }

    section.addEventListener("click", async function (event) {
      var button = event.target.closest("button");
      if (!button || busy) return;
      if (button.hasAttribute("data-kh-edit")) {
        activeEdit = { saleId: button.getAttribute("data-sale"), lineIndex: Number(button.getAttribute("data-kh-edit")) };
        render();
        return;
      }
      if (button.hasAttribute("data-kh-cancel")) {
        activeEdit = null;
        render();
        return;
      }
      if (!button.hasAttribute("data-kh-save")) return;
      var saleId = button.getAttribute("data-sale");
      var lineIndex = Number(button.getAttribute("data-kh-save"));
      var input = button.parentElement.querySelector("[data-kh-new-price]");
      var newPrice = Number(input && input.value);
      if (!Number.isFinite(newPrice) || newPrice <= 0) {
        status.textContent = "أدخل سعراً صحيحاً أكبر من صفر.";
        return;
      }
      busy = true;
      status.textContent = "جارٍ حفظ تعديل السعر وتسجيله للمراجعة المالية...";
      try {
        var result = await service.editInvoiceLinePrice({
          saleId: saleId, priceEditId: createEditId(), lineIndex: lineIndex,
          newPrice: newPrice, createdAt: Date.now()
        });
        activeEdit = null;
        var successMessage = "تم تعديل السعر وتسجيله. إجمالي الفاتورة الجديد: " +
          money(result.total) + " $. ستظهر التسوية المالية للمدير للمراجعة.";
        await load();
        status.textContent = successMessage;
      } catch (error) {
        status.textContent = "لم يتم تعديل الفاتورة: " + (error && (error.code || error.message) || "خطأ غير معروف");
      } finally {
        busy = false;
        render();
      }
    });
    await load();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { start().catch(function (error) {
      var status = document.getElementById("khEmployeeInvoicesStatus");
      if (status) status.textContent = "تعذر فتح فواتير الموظف: " + (error && error.message || "خطأ");
    }); }, { once: true });
  } else {
    start().catch(function (error) {
      var status = document.getElementById("khEmployeeInvoicesStatus");
      if (status) status.textContent = "تعذر فتح فواتير الموظف: " + (error && error.message || "خطأ");
    });
  }
})(window);
