const fs = require("node:fs");
const http = require("node:http");
const { chromium } = require("playwright");

(async () => {
  const source = fs.readFileSync("js/measurement-app.js", "utf8");
  const start = source.indexOf("function restorePhotosSafe(photos){");
  const end = source.indexOf("  function doRestore(file){", start);
  if (start < 0 || end < 0) throw new Error("Could not isolate production restorePhotosSafe function");
  const helper = source.slice(start, end).trim();

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end("<!doctype html><title>isolated restore test</title>");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    const result = await page.evaluate(async ({ helper }) => {
      const open = () => new Promise((resolve, reject) => {
        const req = indexedDB.open("khushfa-restore-test", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("photos");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const database = await open();
      const seed = database.transaction("photos", "readwrite");
      seed.objectStore("photos").put("keep-local-version", "existing");
      await new Promise((resolve, reject) => {
        seed.oncomplete = resolve;
        seed.onerror = () => reject(seed.error);
        seed.onabort = () => reject(seed.error);
      });

      const db = () => Promise.resolve(database);
      const restorePhotosSafe = new Function("db", helper + "; return restorePhotosSafe;")(db);
      const report = await restorePhotosSafe({
        existing: "backup-must-not-overwrite",
        added: "new-photo-data"
      });
      const readAll = database.transaction("photos", "readonly");
      const store = readAll.objectStore("photos");
      const existingReq = store.get("existing");
      const addedReq = store.get("added");
      const values = await new Promise((resolve, reject) => {
        readAll.oncomplete = () => resolve({ existing: existingReq.result, added: addedReq.result });
        readAll.onerror = () => reject(readAll.error);
      });
      database.close();
      indexedDB.deleteDatabase("khushfa-restore-test");
      return { report, values };
    }, { helper });
    if (result.report.added !== 1 || result.report.skipped !== 1) throw new Error("Unexpected restore counts: " + JSON.stringify(result));
    if (result.values.existing !== "keep-local-version") throw new Error("Existing photo was overwritten");
    if (result.values.added !== "new-photo-data") throw new Error("New photo was not written");
    console.log("PASS: production restorePhotosSafe ran in Chromium with real IndexedDB");
    console.log(JSON.stringify(result));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
