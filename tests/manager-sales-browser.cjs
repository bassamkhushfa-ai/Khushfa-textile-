"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => dialog.accept());
  try {
    await page.setContent('<!doctype html><html lang="ar"><meta charset="utf-8"><body><main id="khushfaApp"></main></body></html>');
    await page.evaluate(() => {
      window.KhushfaMeasurementRecords = { async list() { return []; } };
      window.KHUSHFA_FIREBASE = {
        firestoreApi: { collection(_db, ...segments) { return segments.join("/"); }, async getDocs() { return { docs: [] }; } },
        db: {},
        managerSession: { uid: "manager-1", storeId: "store-1", role: "manager", email: "manager@example.test", emailVerified: true }
      };
      const catalog = {
        groups: [{ id: "group-1", name: "بالمن", active: true }],
        materials: [
          { id: "material-1", groupId: "group-1", name: "بالمن", number: "1", active: true, retailPrice: 5, wholesalePrice: 4 },
          { id: "material-2", groupId: "group-1", name: "بالمن", number: "2", active: true, retailPrice: 6, wholesalePrice: 5 }
        ],
        rollBalances: [
          { id: "material-1|roll-15", materialId: "material-1", rollId: "roll-15", available: 15, warehouse: 1 },
          { id: "material-1|roll-10", materialId: "material-1", rollId: "roll-10", available: 10, warehouse: 2 },
          { id: "material-2|roll-20", materialId: "material-2", rollId: "roll-20", available: 20, warehouse: 3 }
        ]
      };
      window.__postedSales = [];
      window.__priceEdits = [];
      window.__salesHistory = [
        { id: "sale_voided_1", saleId: "sale_voided_1", status: "void", kind: "retail", customerName: "عميل تجريبي", total: 30, createdAt: Date.now(), lines: [] },
        { id: "sale_posted_1", saleId: "sale_posted_1", status: "posted", kind: "retail", customerName: "عميل قائم", total: 20, netTotal: 20, createdAt: Date.now(), lines: [{ lineId: "1", id: "1", materialId: "material-1", rollId: "roll-15", quantity: 5, salePrice: 4, lineTotal: 20 }] }
      ];
      window.KHUSHFA_STORES_PRODUCTION_INVENTORY_CATALOG_READER = {
        createProductionStoresInventoryCatalogReader() { return { async listCatalog() { return JSON.parse(JSON.stringify(catalog)); } }; }
      };
      window.KHUSHFA_STORES_PRODUCTION_SALE_READER = {
        createProductionStoresSaleReader() { return { async listSales() { return JSON.parse(JSON.stringify(window.__salesHistory)); } }; }
      };
      window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_SALE_REVERSAL = {
        createDeployedSchemaSaleReversal() {
          return {
            async voidSale({ saleId }) {
              const sale = window.__salesHistory.find(item => item.saleId === saleId);
              sale.status = "void";
              return { saleId, quantity: sale.lines.reduce((sum, line) => sum + line.quantity, 0) };
            },
            async restoreSale({ saleId }) {
              const sale = window.__salesHistory.find(item => item.saleId === saleId);
              sale.status = "posted";
              return { saleId, quantity: sale.lines.reduce((sum, line) => sum + line.quantity, 0) };
            }
          };
        }
      };
      window.KHUSHFA_STORES_PRODUCTION_SALE_PRICE_EDIT = {
        createProductionStoresSalePriceEditService() {
          return { async editInvoiceLinePrice(args) {
            window.__priceEdits.push(args);
            const sale = window.__salesHistory.find(item => item.saleId === args.saleId);
            const line = sale.lines[args.lineIndex];
            const nextLineTotal = Math.round(line.quantity * args.newPrice * 100) / 100;
            const delta = nextLineTotal - line.lineTotal;
            line.salePrice = args.newPrice; line.p = args.newPrice; line.lineTotal = nextLineTotal;
            sale.total += delta; sale.netTotal += delta;
            return { saleId: sale.saleId, total: sale.total, netTotal: sale.netTotal };
          } };
        }
      };
      window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_SALE = {
        createDeployedSchemaStoresSale() {
          return { async postSale(args) {
            window.__postedSales.push(JSON.parse(JSON.stringify(args)));
            const total = args.lines.reduce((sum, line) => sum + line.quantity * line.salePrice, 0);
            const result = { saleId: args.saleId, invoiceNo: args.invoiceNo, total, discount: args.discount, netTotal: total - args.discount, rollCount: 1 };
            window.__salesHistory.push({
              id: result.saleId, saleId: result.saleId, status: "posted", kind: args.kind,
              customerName: args.customerName, total, netTotal: result.netTotal,
              createdAt: args.timestamp, lines: args.lines.map((line,index) => ({
                id: String(index+1), lineId: String(index+1), ...line,
                lineTotal: line.quantity * line.salePrice
              }))
            });
            return result;
          } };
        }
      };
    });
    await page.addScriptTag({ path: path.resolve("js/measurement-utils.js") });
    await page.addScriptTag({ path: path.resolve("js/manager-app.js") });
    await page.addScriptTag({ path: path.resolve("js/manager-sales.js") });
    await page.locator('button[data-page="sales"]').click();
    await page.getByText("جارٍ تحميل المواد والرولات...").waitFor({ state: "detached" });
    await page.locator('[data-ms-field="groupId"]').selectOption("group-1");
    await page.locator('[data-ms-field="materialId"]').selectOption("material-1");
    const rollSelect = page.locator('[data-ms-field="rollId"]');
    await rollSelect.selectOption("roll-10");
    const rollLabel = await rollSelect.locator('option:checked').innerText();
    assert.match(rollLabel, /رول roll-10/);
    assert.match(rollLabel, /10 م/);
    assert.match(rollLabel, /المستودع 2/);

    const quantity = page.locator('[data-ms-field="quantity"]');
    assert.equal(await quantity.getAttribute("max"), "10");
    await quantity.fill("10.01");
    await page.locator("#ms-submit").click();
    await page.getByText(/الكمية أكبر من المتبقي في الرول المحدد/).waitFor();
    assert.equal(await page.evaluate(() => window.__postedSales.length), 0);

    await quantity.fill("7.5");
    await page.locator("#ms-submit").click();
    await page.getByText(/تم حفظ الفاتورة رقم/).waitFor();
    const sale = await page.evaluate(() => window.__postedSales[0]);
    assert.equal(sale.kind, "retail");
    assert.equal(sale.lines.length, 1);
    assert.deepEqual(sale.lines[0], {
      materialId: "material-1", rollId: "roll-10", name: "بالمن",
      num: "1", roll: "roll-10", quantity: 7.5, salePrice: 5
    });
    assert.equal(sale.currency, "USD");
    assert.equal(sale.discount, 0);

    await page.locator('[data-ms-edit-prices="sale_posted_1"]').click();
    await page.locator('[data-ms-price-input="0"]').fill("6");
    await page.locator('[data-ms-price-save="0"]').click();
    await page.getByText(/الإجمالي الجديد قبل الحسم: 30/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.__priceEdits.map(edit => ({
      saleId: edit.saleId, lineIndex: edit.lineIndex, newPrice: edit.newPrice
    }))), [{ saleId: "sale_posted_1", lineIndex: 0, newPrice: 6 }]);

    assert.equal(await page.locator('[data-ms-restore="sale_voided_1"]').count(), 1);
    await page.locator('[data-ms-restore="sale_voided_1"]').click();
    await page.getByText(/تمت استعادة الفاتورة sale_voided_1/).waitFor();
    assert.equal(await page.locator('[data-ms-void="sale_voided_1"]').count(), 1);

    await page.locator('[data-ms-void="sale_posted_1"]').click();
    await page.getByText(/تم إلغاء الفاتورة sale_posted_1/).waitFor();
    assert.equal(await page.locator('[data-ms-restore="sale_posted_1"]').count(), 1);
    await page.locator('[data-ms-restore="sale_posted_1"]').click();
    await page.getByText(/تمت استعادة الفاتورة sale_posted_1/).waitFor();
    assert.equal(await page.locator('[data-ms-void="sale_posted_1"]').count(), 1);

    await page.locator("#ms-kind").selectOption("wholesale");
    assert.equal(await page.locator("#ms-credit-fields").isHidden(), true);
    await page.locator("#ms-sale-discount").fill("1");
    await page.locator('[data-ms-field="groupId"]').selectOption("group-1");
    await page.locator('[data-ms-field="materialId"]').selectOption("material-2");
    await page.locator('[data-ms-field="rollId"]').selectOption("roll-20");
    await page.locator('[data-ms-field="quantity"]').fill("2");
    await page.locator("#ms-submit").click();
    await page.getByText(/تم حفظ الفاتورة رقم/).waitFor();
    const secondSale = await page.evaluate(() => window.__postedSales[1]);
    assert.equal(secondSale.kind, "wholesale");
    assert.equal(secondSale.customerName, "");
    assert.equal(secondSale.discount, 1);
    assert.equal(secondSale.lines[0].materialId, "material-2");
    assert.equal(secondSale.lines[0].salePrice, 5);

    const layout = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      controlsFit: [...document.querySelectorAll("#manager-sales-root input, #manager-sales-root select, #manager-sales-root button")].every(el => {
        const rect = el.getBoundingClientRect();
        return rect.left >= -1 && rect.right <= document.documentElement.clientWidth + 1;
      })
    }));
    assert.ok(layout.document <= layout.viewport + 1, "mobile sales screen should not overflow horizontally: " + JSON.stringify(layout));
    assert.equal(layout.controlsFit, true, "sales controls should fit mobile viewport");
    await page.setViewportSize({ width: 1440, height: 900 });
    const desktop = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    assert.equal(desktop, true, "desktop sales screen should not overflow horizontally");
    assert.deepEqual(errors, [], "sales screen should not emit uncaught browser errors");
    console.log("PASS: manager sales uses deployed-schema catalog, invoice, stock and price-edit adapters");
    console.log("PASS: selected-roll quantity limit prevents posting an oversell");
    console.log("PASS: invoice discounts are submitted separately from line prices");
    console.log("PASS: manager can void and restore invoices through the deployed-schema reversal adapter");
    console.log("PASS: credit-account controls remain disabled without deployed ledger support");
    console.log("PASS: mobile and desktop sales layouts fit without horizontal overflow");
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
