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
      window.__sales = [{
        id: "sale-1", saleId: "sale-1", status: "posted", kind: "wholesale",
        customerName: "عميل تجريبي", total: 40, paidAmount: 5, discountAmount: 2,
        outstandingAmount: 33, customerAccountId: "customer-1", createdAt: Date.now(),
        lines: [
          { lineId: "1", materialId: "fabric-a", rollId: "roll-1", quantity: 5, salePrice: 4, lineTotal: 20 },
          { lineId: "2", materialId: "fabric-b", rollId: "roll-2", quantity: 4, salePrice: 5, lineTotal: 20 }
        ]
      }];
      window.__editCalls = [];
      window.KHUSHFA_STORE_EMPLOYEE_SESSION = {
        uid: "employee-1", workspaceId: "store-1", storeId: "store-1",
        role: "employee", email: "employee@example.test", emailVerified: true
      };
      window.KHUSHFA_FIREBASE = {
        db: {},
        firestoreApi: {
          collection(_db, ...segments) { return segments.join("/"); },
          async getDocs() {
            return { docs: window.__sales.map(sale => ({ id: sale.id, data: () => JSON.parse(JSON.stringify(sale)) })) };
          }
        }
      };
      window.KHUSHFA_STORES_SALE_PRICE_EDIT = {
        createStoresSalePriceEditService() {
          return {
            async editInvoiceLinePrice(args) {
              window.__editCalls.push(args);
              const sale = window.__sales.find(row => row.saleId === args.saleId);
              const line = sale.lines[args.lineIndex];
              const nextLineTotal = Math.round(line.quantity * args.newPrice * 100) / 100;
              const delta = nextLineTotal - line.lineTotal;
              sale.priceOverrides = sale.priceOverrides || {};
              sale.priceOverrides[line.lineId] = { salePrice: args.newPrice, lineTotal: nextLineTotal };
              sale.total += delta;
              sale.outstandingAmount += delta;
              line.lineTotal = nextLineTotal;
              return { saleId: sale.saleId, total: sale.total, outstandingAmount: sale.outstandingAmount };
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
