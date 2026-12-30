"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  const posted = [];
  const restored = [];
  const voided = [];

  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.setContent('<!doctype html><html lang="ar"><meta charset="utf-8"><body><main id="khushfaApp"></main></body></html>');
    await page.evaluate(() => {
      window.KhushfaMeasurementRecords = { async list() { return []; } };
      window.KHUSHFA_FIREBASE = {
        firestoreApi: {
          collection(_db, ...segments) { return segments.join("/"); },
          async getDocs() { return { docs: window.__salesHistory.map(sale => ({ id: sale.saleId, data: () => ({ ...sale }) })) }; }
        }, db: {},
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
      window.__restoredSales = [];
      window.__voidedSales = [];
      window.__priceEdits = [];
      window.__salesHistory = [
        { saleId: "sale_voided_1", status: "void", kind: "retail", customerName: "عميل تجريبي", total: 30, createdAt: Date.now() },
        { saleId: "sale_posted_1", status: "posted", kind: "retail", customerName: "عميل قائم", total: 20, createdAt: Date.now(), lines: [{ lineId: "1", materialId: "material-1", rollId: "roll-15", quantity: 5, salePrice: 4, lineTotal: 20 }] }
      ];
      window.confirm = () => true;
      window.KHUSHFA_STORES_CATALOG = {
        createStoresCatalogService() { return { async listCatalog() { return JSON.parse(JSON.stringify(catalog)); } }; }
      };
      window.__accounts = [{ id: "account-1", name: "زبون آجل", balance: 120, status: "active" }];
      window.KHUSHFA_STORES_CUSTOMER_ACCOUNTS = {
        createStoresCustomerAccountService() {
          return {
            async listAccounts() { return JSON.parse(JSON.stringify(window.__accounts)); },
            async createAccount(args) {
              const account = { ...args, id: args.accountId, balance: args.openingBalance, status: "active" };
              window.__accounts.push(account);
              return { accountId: account.id, name: account.name, balance: account.balance };
            }
          };
        }
      };
      window.KHUSHFA_STORES_SALE_PRICE_EDIT = {
        createStoresSalePriceEditService() {
          return { async editInvoiceLinePrice(args) {
            window.__priceEdits.push(args);
            const sale = window.__salesHistory.find(item => item.saleId === args.saleId);
            const line = sale.lines[args.lineIndex];
            const nextLineTotal = Math.round(line.quantity * args.newPrice * 100) / 100;
            const delta = nextLineTotal - line.lineTotal;
            sale.priceOverrides = sale.priceOverrides || {};
            sale.priceOverrides[line.lineId] = { salePrice: args.newPrice, lineTotal: nextLineTotal };
            sale.total += delta; line.lineTotal = nextLineTotal;
            if (sale.customerAccountId) sale.outstandingAmount += delta;
            return { saleId: sale.saleId, total: sale.total, outstandingAmount: sale.outstandingAmount };
          } };
        }
      };
      window.KHUSHFA_STORES_SALE = {
        createStoresSaleService() {
          return { async postSale(args) {
            window.__postedSales.push(JSON.parse(JSON.stringify(args)));
            const result = { saleId: args.saleId, total: args.lines.reduce((sum, line) => sum + line.quantity * line.salePrice, 0), rollCount: 1 };
            window.__salesHistory.push({ saleId: result.saleId, status: "posted", kind: args.kind, customerName: args.customerName, total: result.total, createdAt: Date.now() });
            return result;
          },
          async restoreSale(args) {
            window.__restoredSales.push(args.saleId);
            const sale = window.__salesHistory.find(item => item.saleId === args.saleId);
            sale.status = "posted";
            return { saleId: args.saleId, deductedQuantity: 7.5 };
          },
          async voidSale(args) {
            window.__voidedSales.push(args.saleId);
            const sale = window.__salesHistory.find(item => item.saleId === args.saleId);
            sale.status = "void";
            return { saleId: args.saleId, restoredQuantity: 7.5 };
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
    assert.deepEqual(sale.lines[0], { materialId: "material-1", rollId: "roll-10", quantity: 7.5, salePrice: 5 });
    await page.locator('[data-ms-edit-prices="sale_posted_1"]').click();
    await page.locator('[data-ms-price-input="0"]').fill("6");
    await page.locator('[data-ms-price-save="0"]').click();
    await page.getByText(/الإجمالي الجديد: 30/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.__priceEdits.map(edit => ({ saleId: edit.saleId, lineIndex: edit.lineIndex, newPrice: edit.newPrice }))), [{ saleId: "sale_posted_1", lineIndex: 0, newPrice: 6 }]);
    await page.locator('[data-ms-restore="sale_voided_1"]').click();
    await page.getByText(/تمت استعادة الفاتورة sale_voided_1/).waitFor();
    await page.locator('[data-ms-restore="sale_voided_1"]').waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => window.__restoredSales), ["sale_voided_1"]);
    assert.equal(await page.locator('[data-ms-restore="sale_voided_1"]').count(), 0, "restored invoice should no longer show restore action");

    const newSaleId = sale.saleId;
    await page.locator('[data-ms-void="' + newSaleId + '"]').click();
    await page.getByText(new RegExp("تم إلغاء الفاتورة " + newSaleId)).waitFor();
    await page.locator('[data-ms-void="' + newSaleId + '"]').waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => window.__voidedSales), [newSaleId]);
    await page.locator('[data-ms-restore="' + newSaleId + '"]').click();
    await page.getByText(new RegExp("تمت استعادة الفاتورة " + newSaleId)).waitFor();
    assert.deepEqual(await page.evaluate(() => window.__restoredSales), ["sale_voided_1", newSaleId]);

    await page.locator("#ms-kind").selectOption("wholesale");
    await page.locator("#ms-credit-fields").waitFor({ state: "visible" });
    await page.locator("#ms-account").selectOption("account-1");
    assert.match(await page.locator("#ms-account-balance").innerText(), /120/);
    await page.locator("#ms-paid").fill("2");
    await page.locator("#ms-discount").fill("1");
    await page.locator('[data-ms-field="groupId"]').selectOption("group-1");
    await page.locator('[data-ms-field="materialId"]').selectOption("material-2");
    await page.locator('[data-ms-field="rollId"]').selectOption("roll-20");
    await page.locator('[data-ms-field="quantity"]').fill("2");
    await page.locator("#ms-submit").click();
    await page.getByText(/تم حفظ الفاتورة رقم/).waitFor();
    const creditSale = await page.evaluate(() => window.__postedSales[1]);
    assert.equal(creditSale.kind, "wholesale");
    assert.equal(creditSale.customerAccountId, "account-1");
    assert.equal(creditSale.customerName, "زبون آجل");
    assert.equal(creditSale.paidAmount, 2);
    assert.equal(creditSale.discountAmount, 1);
    assert.equal(creditSale.lines[0].materialId, "material-2");
    assert.equal(creditSale.lines[0].salePrice, 5);

    await page.locator("#ms-new-account").click();
    await page.locator("#ms-new-account-name").fill("حساب جديد");
    await page.locator("#ms-new-account-opening").fill("35");
    await page.locator("#ms-create-account").click();
    await page.getByText("تم إنشاء حساب الزبون.").waitFor();
    const createdAccount = await page.evaluate(() => window.__accounts[1]);
    assert.equal(createdAccount.name, "حساب جديد");
    assert.equal(createdAccount.balance, 35);
    assert.equal(await page.locator("#ms-account").inputValue(), createdAccount.id);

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
    console.log("PASS: manager sales group → material → manually selected roll flow");
    console.log("PASS: selected-roll quantity limit prevents posting an oversell");
    console.log("PASS: successful sale payload preserves the selected roll and quantity");
    console.log("PASS: manager can edit a saved invoice line price without changing stock");
    console.log("PASS: posted invoice can be voided and its stock is restored by the service");
    console.log("PASS: voided invoice can then be restored and deducted again by the service");
    console.log("PASS: mobile and desktop sales layouts fit without horizontal overflow");
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
