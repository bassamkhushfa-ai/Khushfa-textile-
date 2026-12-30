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
  await page.addScriptTag({ path: path.resolve("js/measurement-utils.js") });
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

  await page.getByRole("button", { name: "الرئيسية" }).click();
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
  await page.getByRole("button", { name: "الرئيسية" }).click();
  assert.equal(await page.locator("#saved-records").count(), 0);

  // Responsive regression: exercise both manager screens at phone and desktop widths.
  for (const viewport of [{ width: 390, height: 844, label: "mobile" }, { width: 1440, height: 900, label: "desktop" }]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const screen of ["curtain", "roller"]) {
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
      await page.getByRole("button", { name: "الرئيسية" }).click();
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  assert.deepEqual(errors, [], "browser page should not emit uncaught errors");
  console.log("PASS: roller calculation without persistence");
  console.log("PASS: curtain calculation without persistence");
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
