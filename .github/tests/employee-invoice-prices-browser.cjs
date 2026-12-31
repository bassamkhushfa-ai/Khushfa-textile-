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
    await page.setContent('<!doctype html><html lang="ar"><meta charset="utf-8"><body><main><section id="khEmployeeApp"></section></main></body></html>');
    await page.evaluate(() => {
      window.__headers = [{
        id: "sale-1", no: "105", ts: Date.now(), d: "2026-12-31",
        cust: "عميل تجريبي", kind: "wholesale", currency: "USD",
        disc: 2, void: false
      }];
      window.__lines = {
        "sale-1": [
          { id: "1", mid: "fabric-a", rid: "roll-1", name: "بالمن/1", q: 5, p: 4 },
          { id: "2", mid: "fabric-b", rid: "roll-2", name: "بالمن/2", q: 4, p: 5 }
        ]
      };
      window.__editCalls = [];
      window.KHUSHFA_STORE_EMPLOYEE_SESSION = {
        uid: "employee-1", workspaceId: "store-1", storeId: "store-1",
        role: "employee", email: "employee@example.test", emailVerified: true
      };
      window.KHUSHFA_FIREBASE = {
        db: {},
        firestoreApi: {
          collection(_db, ...segments) { return segments.join("/"); },
          async getDocs(path) {
            if (path === "stores/store-1/sales") {
              return { docs: window.__headers.map(sale => ({
                id: sale.id, data: () => JSON.parse(JSON.stringify(sale))
              })) };
            }
            const saleId = path.split("/")[3];
            const rows = window.__lines[saleId] || [];
            return { docs: rows.map(line => ({
              id: line.id, data: () => JSON.parse(JSON.stringify(line))
            })) };
          }
        }
      };
      window.KHUSHFA_STORES_SALE_PRICE_EDIT = {
        createProductionStoresSalePriceEditService() {
          return {
            async editInvoiceLinePrice(args) {
              window.__editCalls.push(args);
              const line = window.__lines[args.saleId][args.lineIndex];
              line.p = args.newPrice;
              const total = window.__lines[args.saleId].reduce((sum, item) => sum + item.q * item.p, 0);
              return { saleId: args.saleId, total: total };
            }
          };
        }
      };
    });
    await page.addScriptTag({ path: path.join(__dirname, "../../js/employee-invoice-prices.js") });
    await page.getByText("فواتير المبيعات المحفوظة").waitFor();
    await page.getByText("إجمالي الفاتورة: 40 $").waitFor();
    await page.locator('[data-kh-edit="0"]').click();
    await page.locator("[data-kh-new-price]").fill("6");
    await page.locator('[data-kh-save="0"]').click();
    await page.getByText("إجمالي الفاتورة الجديد: 50 $.").waitFor();
    assert.equal(await page.locator("#khEmployeeInvoicePrices").innerText().then(x => x.includes("سعر المتر: 6 $")), true);
    assert.deepEqual(await page.evaluate(() => window.__editCalls.map(call => ({
      saleId: call.saleId, lineIndex: call.lineIndex, newPrice: call.newPrice
    }))), [{ saleId: "sale-1", lineIndex: 0, newPrice: 6 }]);
    const visible = await page.locator("#khEmployeeInvoicePrices").innerText();
    assert.equal(/الأرباح|سعر الشراء|تكلفة البضاعة|هامش الربح/.test(visible), false);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
