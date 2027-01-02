const fs = require("node:fs");
const http = require("node:http");
const { chromium } = require("playwright");
const keys = ["cats","whs","whf","inv","invg","stk","stkg","mov","sal","pur"];

(async () => {
  const source = fs.readFileSync("js/measurement-app.js", "utf8");
  const helperStart = source.indexOf("function restorePhotosSafe(photos){");
  const restoreStart = source.indexOf("  function doRestore(file){", helperStart);
  const restoreEnd = source.indexOf("  document.getElementById(\"bkBtn\")", restoreStart);
  if ([helperStart, restoreStart, restoreEnd].some(x => x < 0)) throw new Error("Could not isolate production restore functions");
  const helper = source.slice(helperStart, restoreStart).trim();
  const restore = source.slice(restoreStart, restoreEnd).trim();

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end("<!doctype html><title>full restore integration test</title>");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await page.evaluate(async ({ helper, restore }) => {
      const dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open("khushfa-full-restore-test", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("photos");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const database = await dbPromise;
      const db = () => Promise.resolve(database);
      const localStore = new Map();
      const localStorage = {
        setItem(k, v) { localStore.set(k, String(v)); },
        getItem(k) { return localStore.has(k) ? localStore.get(k) : null; }
      };
      const keys = ["cats","whs","whf","inv","invg","stk","stkg","mov","sal","pur"];
      const names = ["cat","wh","whf","inv","invg","stk","stkg","mov","sal","pur"];
      const LED = {};
      keys.forEach((key, i) => { LED[names[i]] = { key: "test-" + key, arr: [] }; });
      const store = { jobs: {} };
      const fabs = [];
      const alerts = [];
      let reloads = 0;
      const fakeWindow = { __ks() {} };
      const fakeLocation = { reload() { reloads++; } };
      const normalize = x => x;
      const confirm = () => true;
      const alert = x => alerts.push(String(x));
      const fn = new Function("db","store","fabs","LED","KEY2","FKEY","normalize","window","location","localStorage","confirm","alert","FileReader",
        helper + "\n" + restore + "\nreturn doRestore;");
      const doRestore = fn(db,store,fabs,LED,"test-store","test-fabs",normalize,fakeWindow,fakeLocation,localStorage,confirm,alert,FileReader);
      const backup = {
        app:"khushfa-measure",
        store:{jobs:{jobNew:{name:"backup-new"},jobCollision:{name:"backup-overwrite"}}},
        fabs:[{id:"fabNew",label:"new"},{id:"fabCollision",label:"backup-overwrite"}],
        photos:{photoNew:"new-photo",photoCollision:"backup-overwrite"}
      };
      keys.forEach((key, i) => { backup[key] = [{id:key+"New",v:"new"},{id:key+"Collision",v:"backup-overwrite"}]; });
      store.jobs.jobCollision = {name:"keep-local"};
      fabs.push({id:"fabCollision",label:"keep-local"});
      keys.forEach((key, i) => LED[names[i]].arr.push({id:key+"Collision",v:"keep-local"}));
      const seed = database.transaction("photos","readwrite");
      seed.objectStore("photos").put("keep-local","photoCollision");
      await new Promise((resolve,reject) => { seed.oncomplete=resolve;seed.onerror=()=>reject(seed.error); });
      async function importBackup() {
        const file = new File([JSON.stringify(backup)],"backup.json",{type:"application/json"});
        const expectedAlerts = alerts.length + 1;
        doRestore(file);
        await new Promise((resolve, reject) => {
          const deadline = Date.now() + 5000;
          (function waitForRestore() {
            if (alerts.length >= expectedAlerts) return resolve();
            if (Date.now() >= deadline) return reject(new Error("Timed out waiting for full restore completion"));
            setTimeout(waitForRestore, 10);
          })();
        });
      }
      await importBackup();
      const first = {
        jobNew: !!store.jobs.jobNew,
        jobCollision: store.jobs.jobCollision.name,
        fabNew: fabs.some(x=>x.id==="fabNew"),
        fabCollision: fabs.find(x=>x.id==="fabCollision").label,
        ledAdded: keys.every((k,i)=>LED[names[i]].arr.some(x=>x.id===k+"New")),
        ledCollisionPreserved: keys.every((k,i)=>LED[names[i]].arr.find(x=>x.id===k+"Collision").v==="keep-local"),
        savedStore: JSON.parse(localStorage.getItem("test-store")),
        savedFabs: JSON.parse(localStorage.getItem("test-fabs")),
        savedLed: keys.map(k => JSON.parse(localStorage.getItem("test-" + k)))
      };
      const photoTx = database.transaction("photos","readonly");
      const photoStore = photoTx.objectStore("photos");
      const pNew = photoStore.get("photoNew");
      const pOld = photoStore.get("photoCollision");
      const photos = await new Promise((resolve,reject)=>{photoTx.oncomplete=()=>resolve({added:pNew.result,collision:pOld.result});photoTx.onerror=()=>reject(photoTx.error);});
      await importBackup();
      const countsAfterRepeat = {
        jobs:Object.keys(store.jobs).length,
        fabs:fabs.length,
        led:keys.map((k,i)=>LED[names[i]].arr.length)
      };
      database.close();
      indexedDB.deleteDatabase("khushfa-full-restore-test");
      return {first,photos,countsAfterRepeat,alerts,reloads};
    }, { helper, restore });
    if (!result.first.jobNew || result.first.jobCollision !== "keep-local" ||
        !result.first.fabNew || result.first.fabCollision !== "keep-local" ||
        !result.first.ledAdded || !result.first.ledCollisionPreserved ||
        result.photos.added !== "new-photo" || result.photos.collision !== "keep-local" ||
        !result.first.savedStore.jobs.jobNew || !result.first.savedFabs.some(x=>x.id==="fabNew") ||
        result.first.savedLed.some((arr,i) => !arr.some(x=>x.id===keys[i]+"New") || arr.find(x=>x.id===keys[i]+"Collision").v!=="keep-local") ||
        result.countsAfterRepeat.jobs !== 2 || result.countsAfterRepeat.fabs !== 2 ||
        result.countsAfterRepeat.led.some(n=>n!==2) || result.reloads !== 2) {
      throw new Error("Full restore integration assertions failed: " + JSON.stringify(result));
    }
    console.log("PASS: complete production doRestore merge in Chromium (jobs, fabrics, all 10 LED collections, photos, persistence, collision safety, repeat import)");
    console.log(JSON.stringify({photos:result.photos, countsAfterRepeat:result.countsAfterRepeat, alerts:result.alerts.length, reloads:result.reloads}));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exit(1); });
