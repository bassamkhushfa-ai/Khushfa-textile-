"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setContent('<!doctype html><html lang="ar"><meta charset="utf-8"><body><main id="khushfaApp"></main></body></html>');
  await page.evaluate(() => {
    window.__purchaseCalls = [];
    window.__movementCalls = [];
    window.__transferCalls = [];
    window.KHUSHFA_FIREBASE = {
      firestoreApi: {}, db: {},
      managerSession: { uid: "manager-1", storeId: "store-1", role: "manager", emailVerified: true, email: "manager@example.test" }
    };
    window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_STOCK_PURCHASE = {
      createDeployedSchemaStockPurchase: () => ({
        postPurchase: async args => {
          window.__purchaseCalls.push(args);
          return { totalQuantity: Number(args.lines[0].quantity), rollCount: 1 };
        }
      })
    };
    window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_STOCK_MOVEMENTS = {
      createDeployedSchemaStockMovements: () => ({
        postMovement: async args => {
          window.__movementCalls.push(args);
          return { available: args.type === "out" ? 10 : 14 };
        }
      })
    };
    window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_WAREHOUSE_TRANSFER = {
      createDeployedSchemaWarehouseTransfer: () => ({
        transfer: async args => {
          window.__transferCalls.push(args);
          return { from: { available: 7 }, to: { available: 13 } };
        }
      })
    };
    window.KHUSHFA_STORES_PRODUCTION_INVENTORY_CATALOG_READER = {
      createProductionStoresInventoryCatalogReader: () => ({
        listCatalog: async () => ({
          materials: [{
            materialId: "mat-1", groupName: "بالمن", name: "بالمن", number: "1",
            rolls: [
              { rollId: "roll-1", name: "الرول القائم", warehouse: "1", available: 12 },
              { rollId: "roll-2", name: "رول المستودع الثاني", warehouse: "2", available: 8 }
            ]
          }]
        })
      })
    };
  });
  await page.addScriptTag({ path: path.resolve("js/measurement-utils.js") });
  await page.addScriptTag({ path: path.resolve("js/manager-customer-accounts.js") });
  await page.evaluate(() => {
    window.__customerAccountServiceCalls = 0;
    window.KHUSHFA_STORES_CUSTOMER_ACCOUNTS = {
      createStoresCustomerAccountService: () => {
        window.__customerAccountServiceCalls++;
        throw new Error("candidate customer account service must remain disabled");
      }
    };
  });
  await page.addScriptTag({ path: path.resolve("js/manager-app.js") });
  await page.locator('button[data-page="roller"]').click();
  await page.locator('#rparts [data-w="0"]').fill("100");
  await page.locator('#rparts [data-h="0"]').fill("300");
  let pieceSummary = await page.locator('#rparts [data-piece-summary]').innerText();
  assert.match(pieceSummary, /325/);
  assert.match(pieceSummary, /3\.25/);
  await page.locator('#rparts [data-h="0"]').fill("100");
  pieceSummary = await page.locator('#rparts [data-piece-summary]').innerText();
  assert.match(pieceSummary, /125/);
  assert.match(pieceSummary, /2/);
  await page.locator("#rp").fill("20");
  await page.locator("#ri").fill("7");
  await page.locator("#rpProduct").selectOption("zeniz");
  await page.locator("#rcalc").click();
  const rollerResult = await page.locator("#rres").innerText();
  assert.match(rollerResult, /40/);
  assert.match(rollerResult, /18/);
  assert.match(rollerResult, /47/);
  assert.equal(await page.locator("#roller-title").count(), 0);
  assert.equal(await page.locator("#save-roller").count(), 0);

  await page.locator("#khManager header.top button.back").click();
  await page.waitForSelector('button[data-page="curtain"]');
  await page.locator('button[data-page="curtain"]').click();
  await page.locator('[data-room-name]').fill("غرفة الاختبار");
  await page.locator('[data-w="0"][data-k="w"]').fill("200");
  await page.locator('[data-w="0"][data-k="h"]').fill("250");
  await page.locator('[data-price="fab"]').fill("10");
  await page.locator('[data-price="tail"]').fill("2");
  await page.locator('[data-price="inst"]').fill("5");
  const curtainSummary = await page.locator("#curtain-summary").innerText();
  assert.match(curtainSummary, /4/);
  assert.match(curtainSummary, /53/);
  assert.equal(await page.locator("#curtain-title").count(), 0);
  assert.equal(await page.locator("#save-curtain").count(), 0);
  await page.locator("#khManager header.top button.back").click();
  await page.waitForSelector('button[data-page="curtain"]');
  assert.equal(await page.locator("#saved-records").count(), 0);

  // Manager purchase UI uses the deployed-schema weighted-cost adapter.
  await page.locator('button[data-page="purchase"]').click();
  await page.waitForFunction(() => document.querySelector('#purchase-material option[value="mat-1"]'));
  await page.locator("#purchase-material").selectOption("mat-1");
  await page.locator("#purchase-roll").fill("roll-1");
  await page.locator("#purchase-quantity").fill("8.5");
  await page.locator("#purchase-unit-cost").fill("3.25");
  await page.locator("#purchase-supplier").fill("مورد اختبار");
  await page.locator("#purchase-save").click();
  await page.waitForFunction(() => window.__purchaseCalls.length === 1);
  let purchaseCall = await page.evaluate(() => window.__purchaseCalls[0]);
  assert.equal(purchaseCall.lines[0].materialId, "mat-1");
  assert.equal(purchaseCall.lines[0].rollId, "roll-1");
  assert.equal(purchaseCall.lines[0].warehouse, "1");
  assert.equal(purchaseCall.lines[0].quantity, 8.5);
  assert.equal(purchaseCall.lines[0].unitCost, 3.25);
  assert.equal(purchaseCall.supplier, "مورد اختبار");

  await page.locator("#purchase-roll").fill("roll-new");
  await page.locator("#purchase-roll-name").fill("رول جديد");
  await page.locator("#purchase-quantity").fill("5");
  await page.locator("#purchase-unit-cost").fill("2.75");
  await page.locator("#purchase-warehouse").selectOption("2");
  // An unknown roll must not be created without explicit confirmation.
  await page.locator("#purchase-save").click();
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__purchaseCalls.length), 1);
  assert.match(await page.locator("#purchase-status").textContent(), /أكد خيار إنشاء رول جديد/);
  await page.locator("#purchase-new-roll").check();
  await page.locator("#purchase-quantity").fill("5");
  await page.locator("#purchase-unit-cost").fill("2.75");
  await page.locator("#purchase-warehouse").selectOption("2");
  await page.locator("#purchase-save").click();
  await page.waitForFunction(() => window.__purchaseCalls.length === 2);
  purchaseCall = await page.evaluate(() => window.__purchaseCalls[1]);
  assert.equal(purchaseCall.lines[0].rollId, "roll-new");
  assert.equal(purchaseCall.lines[0].rollName, "رول جديد");
  assert.equal(purchaseCall.lines[0].warehouse, "2");
  assert.equal(purchaseCall.lines[0].quantity, 5);
  assert.equal(purchaseCall.lines[0].unitCost, 2.75);

  // Manager manual movement requires explicit cost for positive stock-in.
  await page.locator("#khManager header.top button.back").click();
  await page.waitForSelector('button[data-page="curtain"]');
  await page.locator('button[data-page="movements"]').click();
  await page.waitForFunction(() => document.querySelector('#movement-material option[value="mat-1"]'));
  await page.locator("#movement-material").selectOption("mat-1");
  await page.locator("#movement-roll").selectOption("roll-1");
  await page.locator("#movement-type").selectOption("in");
  await page.locator("#movement-quantity").fill("2");
  await page.locator("#movement-save").click();
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__movementCalls.length), 0);
  assert.match(await page.locator("#movement-status").textContent(), /تكلفة متر مؤكدة/);
  await page.locator("#movement-unit-cost").fill("2.5");
  await page.locator("#movement-save").click();
  await page.waitForFunction(() => window.__movementCalls.length === 1);
  const movementCall = await page.evaluate(() => window.__movementCalls[0]);
  assert.equal(movementCall.materialId, "mat-1");
  assert.equal(movementCall.rollId, "roll-1");
  assert.equal(movementCall.type, "in");
  assert.equal(movementCall.quantity, 2);
  assert.equal(movementCall.unitCost, 2.5);

  // Transfer requires two distinct rolls in different warehouses.
  await page.locator("#khManager header.top button.back").click();
  await page.waitForSelector('button[data-page="curtain"]');
  await page.locator('button[data-page="transfer"]').click();
  await page.waitForFunction(() => document.querySelector('#transfer-material option[value="mat-1"]'));
  await page.locator("#transfer-material").selectOption("mat-1");
  await page.locator("#transfer-from").selectOption("roll-1");
  await page.locator("#transfer-to").selectOption("roll-2");
  await page.locator("#transfer-quantity").fill("3");
  await page.locator("#transfer-save").click();
  await page.waitForFunction(() => window.__transferCalls.length === 1);
  const transferCall = await page.evaluate(() => window.__transferCalls[0]);
  assert.equal(transferCall.materialId, "mat-1");
  assert.equal(transferCall.fromRollId, "roll-1");
  assert.equal(transferCall.toRollId, "roll-2");
  assert.equal(transferCall.quantity, 3);

  await page.locator("#khManager header.top button.back").click();
  await page.waitForSelector('button[data-page="curtain"]');

  // Customer account UI must fail closed until production rules support the
  // account balance ledger; the candidate service must never be instantiated.
  await page.locator('button[data-page="customer-accounts"]').click();
  assert.match(await page.locator("#manager-customer-accounts").innerText(), /غير مفعّلة حالياً على قاعدة الإنتاج/);
  assert.match(await page.locator("#manager-customer-accounts").innerText(), /لا تسمح بدفتر الأرصدة/);
  assert.equal(await page.evaluate(() => window.__customerAccountServiceCalls), 0);
  await page.locator("#khManager header.top button.back").click();
  await page.waitForSelector('button[data-page="curtain"]');

  // Responsive regression: exercise manager screens at phone and desktop widths.
  for (const viewport of [{ width: 390, height: 844, label: "mobile" }, { width: 1440, height: 900, label: "desktop" }]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const screen of ["curtain", "roller", "purchase", "movements", "transfer"]) {
      await page.locator('button[data-page="' + screen + '"]').click();
      const layout = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        manager: document.querySelector("#khManager").getBoundingClientRect().width,
        controls: [...document.querySelectorAll("#khManager input, #khManager select, #khManager button")].every(el => {
          const rect = el.getBoundingClientRect();
          return rect.width <= document.documentElement.clientWidth + 1 && rect.left >= -1 && rect.right <= document.documentElement.clientWidth + 1;
        })
      }));
      assert.ok(layout.document <= layout.viewport + 1, viewport.label + " " + screen + " should not cause horizontal page overflow: " + JSON.stringify(layout));
      assert.ok(layout.manager <= layout.viewport + 1, viewport.label + " " + screen + " manager shell should fit viewport");
      assert.equal(layout.controls, true, viewport.label + " " + screen + " controls should remain within viewport");
      // Each screen is opened from home; return home before opening the next one.
      await page.locator("#khManager header.top button.back").click();
  await page.waitForSelector('button[data-page="curtain"]');
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  assert.deepEqual(errors, [], "browser page should not emit uncaught errors");
  console.log("PASS: roller calculation without persistence");
  console.log("PASS: curtain calculation without persistence");
  console.log("PASS: manager purchase UI existing and new roll flows");
  console.log("PASS: manager manual movement and warehouse transfer UI flows");
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
