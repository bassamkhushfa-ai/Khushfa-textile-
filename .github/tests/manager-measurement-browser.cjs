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
    const records = [];
    window.__measurementRecords = records;
    window.KhushfaMeasurementRecords = {
      async save(record) {
        const saved = JSON.parse(JSON.stringify({ ...record, id: "record-" + (records.length + 1) }));
        records.unshift(saved);
        return saved.id;
      },
      async list() { return records.map(record => JSON.parse(JSON.stringify(record))); }
    };
  });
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
  await page.locator("#roller-title").fill("اختبار رول المتصفح");
  // Deliberately save without pressing the calculate button.
  await page.locator("#save-roller").click();
  await page.getByText("تم حفظ الحساب بنجاح في مساحة المدير.").waitFor();
  let roller = await page.evaluate(() => window.__measurementRecords[0]);
  assert.equal(roller.type, "roller");
  assert.equal(roller.payload.rollerPrice, "20");
  assert.equal(roller.payload.rollerInstall, "7");
  assert.equal(roller.payload.rollerUnitCost, "9");
  assert.equal(roller.result.area, 2);
  assert.equal(roller.result.value, 40);
  assert.equal(roller.result.cost, 18);
  assert.equal(roller.result.total, 47);

  await page.getByRole("button", { name: "الرئيسية" }).click();
  await page.locator('[data-record="record-1"]').click();
  assert.equal(await page.locator("#rp").inputValue(), "20");
  assert.equal(await page.locator("#ri").inputValue(), "7");
  assert.equal(await page.locator("#rcost").inputValue(), "9");
  const restoredRollerSummary = await page.locator("#rres").innerText();
  assert.match(restoredRollerSummary, /40/);
  assert.match(restoredRollerSummary, /18/);
  assert.match(restoredRollerSummary, /47/);
  assert.equal(await page.locator('#rparts [data-w="0"]').inputValue(), "100");
  assert.equal(await page.locator('#rparts [data-h="0"]').inputValue(), "100");

  await page.getByRole("button", { name: "الرئيسية" }).click();
  await page.locator('button[data-page="curtain"]').click();
  await page.locator('[data-room-name]').fill("غرفة الاختبار");
  await page.locator('[data-w="0"][data-k="w"]').fill("200");
  await page.locator('[data-w="0"][data-k="h"]').fill("250");
  await page.locator('[data-price="fab"]').fill("10");
  await page.locator('[data-price="tail"]').fill("2");
  await page.locator('[data-price="inst"]').fill("5");
  await page.locator("#curtain-title").fill("اختبار ستائر المتصفح");
  await page.locator("#save-curtain").click();
  await page.getByText("تم حفظ الحساب بنجاح في مساحة المدير.").waitFor();
  const curtain = await page.evaluate(() => window.__measurementRecords.find(record => record.type === "curtain"));
  assert.ok(curtain, "curtain snapshot should be saved");
  assert.equal(curtain.payload.rooms[0].name, "غرفة الاختبار");
  assert.equal(curtain.payload.rooms[0].wins[0].w, "200");
  assert.equal(curtain.payload.rooms[0].wins[0].h, "250");
  assert.equal(curtain.result.fabricMeters, 4);
  assert.equal(curtain.result.total, 53);

  await page.getByRole("button", { name: "الرئيسية" }).click();
  await page.locator('[data-record="record-2"]').click();
  assert.equal(await page.locator('[data-room-name]').inputValue(), "غرفة الاختبار");
  assert.equal(await page.locator('[data-w="0"][data-k="w"]').inputValue(), "200");
  assert.equal(await page.locator('[data-w="0"][data-k="h"]').inputValue(), "250");
  assert.equal(await page.locator('[data-price="fab"]').inputValue(), "10");
  // The restored record is still open; return to home before starting responsive navigation.
  await page.getByRole("button", { name: "الرئيسية" }).click();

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
  console.log("PASS: roller save-without-calculate, saved snapshot, and restore");
  console.log("PASS: curtain calculation, saved snapshot, and restore");
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
