"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.setContent('<!doctype html><html lang="ar"><meta charset="utf-8"><body><main id="target"></main></body></html>');
    await page.evaluate(() => {
      window.__sale = { id: "sale-1", no: "105", ts: Date.now(), cust: "عميل تجريبي", void: false };
      window.__lines = [{ q: 2, p: 6 }];
      window.__finance = { saleId: "sale-1", revenue: 10, costOfGoods: 5, grossProfit: 5 };
      window.__reconciled = [];
      window.KHUSHFA_FIREBASE = {
        db: {},
        managerSession: { uid: "manager-1", storeId: "store-1", role: "manager", emailVerified: true },
        firestoreApi: {
          collection(_db, ...parts) { return parts.join("/"); },
          doc(_db, ...parts) { return parts.join("/"); },
          async getDocs(path) {
            if (path === "stores/store-1/sales") return { docs: [{ id: "sale-1", data: () => ({ ...window.__sale }) }] };
            if (path.endsWith("/priceEdits")) return { docs: [{ id: "edit-1", data: () => ({}) }] };
            if (path.endsWith("/lines")) return { docs: window.__lines.map((line, i) => ({ id: String(i + 1), data: () => ({ ...line }) })) };
            return { docs: [] };
          },
          async getDoc() {
            return { exists: () => true, data: () => ({ ...window.__finance }) };
          }
        }
      };
      window.KHUSHFA_STORES_PRODUCTION_PRICE_RECONCILIATION = {
        createProductionSalePriceReconciliationService() {
          return {
            async reconcileSalePriceEdits({ saleId }) {
              window.__reconciled.push(saleId);
              window.__finance.revenue = 12;
              window.__finance.grossProfit = 7;
              return { saleId, revenue: 12, grossProfit: 7, changed: true };
            }
          };
        }
      };
    });
    await page.addScriptTag({ path: path.join(__dirname, "../../js/manager-sale-price-reconciliation.js") });
    await page.evaluate(() => window.KHUSHFA_MANAGER_PRICE_RECONCILIATION.render(document.getElementById("target")));
    await page.getByText("مراجعة تعديلات أسعار الفواتير").waitFor();
    await page.getByText("الإيراد الحالي: 12 $ — الربح المحسوب: 7 $").waitFor();
    await page.getByRole("button", { name: "تسوية الأرباح" }).click();
    await page.getByText("تمت تسوية أرباح الفاتورة. الإيراد: 12 $، الربح: 7 $.").waitFor();
    assert.deepEqual(await page.evaluate(() => window.__reconciled), ["sale-1"]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
