/* Read-only stock integrity audit. No storage access and no mutations. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.KhushfaStockAudit = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function num(value) {
    var s = String(value == null ? "" : value).trim()
      .replace(/[٠-٩۰-۹]/g, function (d) {
        var n = d.charCodeAt(0);
        return String(n >= 0x06f0 ? n - 0x06f0 : n - 0x0660);
      }).replace(/٫/g, ".").replace(/,/g, ".");
    if (!s || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return null;
    var n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function auditStock(snapshot) {
    snapshot = snapshot || {};
    var materials = Array.isArray(snapshot.materials) ? snapshot.materials : [];
    var movements = Array.isArray(snapshot.movements) ? snapshot.movements : [];
    var sales = Array.isArray(snapshot.sales) ? snapshot.sales : [];
    var issues = [], balances = {}, materialIds = Object.create(null), rollIds = Object.create(null), movementIds = Object.create(null), saleIds = Object.create(null);
    function issue(code, severity, ref, detail) {
      issues.push({ code: code, severity: severity, ref: ref || "", detail: detail || "" });
    }
    materials.forEach(function (m, mi) {
      if (!m || typeof m !== "object" || !m.id) {
        issue("invalid_material", "error", String(mi), "مادة بلا معرّف صالح");
        return;
      }
      var mid = String(m.id);
      if (materialIds[mid]) issue("duplicate_material_id", "error", mid, "معرّف المادة مكرر");
      materialIds[mid] = true;
      if (!Array.isArray(m.rolls)) {
        issue("invalid_roll_list", "error", mid, "قائمة الرولات غير صالحة");
        return;
      }
      m.rolls.forEach(function (r, ri) {
        if (!r || typeof r !== "object" || !r.id) {
          issue("invalid_roll", "error", mid + ":" + ri, "رول بلا معرّف صالح");
          return;
        }
        var rid = String(r.id), key = mid + "|" + rid;
        if (rollIds[key]) issue("duplicate_roll_id", "error", key, "معرّف الرول مكرر ضمن المادة");
        rollIds[key] = true;
        var opening = num(r.open);
        if (opening === null || opening < 0) {
          issue("invalid_opening_balance", "error", key, "رصيد افتتاحي غير صالح أو سالب");
          opening = 0;
        }
        balances[key] = opening;
        if (r.warehouse != null && ["1", "2", "3"].indexOf(String(r.warehouse)) < 0) {
          issue("invalid_warehouse", "warning", key, "رقم المستودع خارج النطاق 1–3");
        }
      });
    });
    movements.forEach(function (v, i) {
      var validMovementIdentity = !!(v && v.id);
      if (!validMovementIdentity) issue("invalid_movement_id", "error", String(i), "حركة بلا معرّف صالح");
      else {
        var movementId = String(v.id);
        if (movementIds[movementId]) {
          issue("duplicate_movement_id", "error", movementId, "معرّف حركة المخزون مكرر");
          validMovementIdentity = false;
        } else movementIds[movementId] = true;
      }
      if (!validMovementIdentity) return;
      var ref = v && (String(v.mid || "") + "|" + String(v.rid || ""));
      if (!v || !v.mid || !v.rid || !Object.prototype.hasOwnProperty.call(balances, ref)) {
        issue("orphan_movement", "error", ref || String(i), "حركة تشير إلى مادة أو رول غير موجود");
        return;
      }
      var q = num(v.q);
      if (q === null || (v.t === "adj" ? q === 0 : q <= 0)) {
        issue("invalid_movement_quantity", "error", ref, "كمية الحركة غير صالحة أو غير رقمية");
        return;
      }
      if (["in", "out", "adj"].indexOf(String(v.t)) < 0) {
        issue("unknown_movement_type", "error", ref, "نوع حركة غير معروف");
        return;
      }
      balances[ref] += v.t === "out" ? -q : q;
    });
    sales.forEach(function (sale, si) {
      if (!sale || typeof sale !== "object") {
        issue("invalid_sale", "error", String(si), "سجل فاتورة بيع غير صالح");
        return;
      }
      var validSaleIdentity = !!sale.id;
      if (!validSaleIdentity) issue("invalid_sale_id", "error", String(si), "فاتورة بيع بلا معرّف صالح");
      else {
        var saleId = String(sale.id);
        if (saleIds[saleId]) {
          issue("duplicate_sale_id", "error", saleId, "معرّف فاتورة البيع مكرر");
          validSaleIdentity = false;
        } else saleIds[saleId] = true;
      }
      if (!validSaleIdentity) return;
      if (!Array.isArray(sale.lines)) {
        issue("invalid_sale_lines", "error", String(sale.id || si), "قائمة بنود الفاتورة غير صالحة");
        return;
      }
      sale.lines.forEach(function (line, li) {
        var lineRef = String(sale.id || si) + ":" + li;
        if (!line || typeof line !== "object") {
          issue("invalid_sale_line", "error", lineRef, "بند بيع غير صالح");
          return;
        }
        if (line.awaitingAllocation) {
          issue("incomplete_sale_allocation", "error", lineRef, "بند بيع لم يكتمل ربطه برول محدد");
          return;
        }
        if (line.external) return;
        if (!line.mid || !line.rid) {
          issue("invalid_sale_line_identity", "error", lineRef, "بند بيع المخزون لا يحتوي معرف المادة والرول");
          return;
        }
        var ref = String(line.mid) + "|" + String(line.rid);
        if (!Object.prototype.hasOwnProperty.call(balances, ref)) {
          issue("orphan_sale_line", "error", ref, "سطر بيع يشير إلى مادة أو رول غير موجود");
          return;
        }
        var q = num(line.q);
        if (q === null || q <= 0) {
          issue("invalid_sale_quantity", "error", ref, "كمية البيع غير موجبة أو غير رقمية");
          return;
        }
        if (!sale.void) balances[ref] -= q;
      });
    });
    Object.keys(balances).forEach(function (key) {
      balances[key] = round2(balances[key]);
      if (balances[key] < -0.0001) issue("negative_roll_balance", "error", key, "الرصيد المحسوب سالب: " + balances[key]);
    });
    var counts = { materials: materials.length, rolls: Object.keys(balances).length, movements: movements.length, sales: sales.filter(function (s) { return s && !s.void; }).length, errors: 0, warnings: 0 };
    issues.forEach(function (x) { if (x.severity === "error") counts.errors++; else counts.warnings++; });
    return Object.freeze({
      readOnly: true,
      balances: Object.freeze(balances),
      issues: Object.freeze(issues.map(function (x) { return Object.freeze(x); })),
      counts: Object.freeze(counts)
    });
  }
  return { auditStock: auditStock };
});
