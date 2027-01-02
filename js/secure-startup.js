(function () {
  "use strict";

  var CFG = {
    apiKey: "AIzaSyAJzeLxBzZlJWh6v1ygE29dnxrkbFCdtlE",
    authDomain: "khushfa-textile.firebaseapp.com",
    projectId: "khushfa-textile",
    storageBucket: "khushfa-textile.firebasestorage.app",
    messagingSenderId: "673514170975",
    appId: "1:673514170975:web:68870f23a23885dee349ea"
  };
  var FIREBASE_BASE = "https://www.gstatic.com/firebasejs/10.12.2/";
  var mode = document.currentScript && document.currentScript.getAttribute("data-mode") === "warehouse" ? "warehouse" : "main";
  var gate = document.getElementById("khushfaGate");
  var appRoot = document.getElementById("khushfaApp");
  var title = document.getElementById("khGateTitle");
  var message = document.getElementById("khGateMessage");
  var form = document.getElementById("khGateForm");
  var emailInput = document.getElementById("khGateEmail");
  var passwordInput = document.getElementById("khGatePassword");
  var submit = document.getElementById("khGateSubmit");
  var registerButton = document.getElementById("khGateRegister");
  var errorBox = document.getElementById("khGateError");
  var logoutButton = document.getElementById("khGateLogout");
  var turnstileWidgetId = null;
  var turnstileToken = "";
  var turnstileLoadAttempts = 0;
  var TURNSTILE_SITE_KEY = "0x4AAAAAAHNwiYl6Z-CbxpHA";
  // Set only after the Cloudflare Worker has been deployed and its URL confirmed.
  var TURNSTILE_VERIFY_URL = "";
  var authApi, firestoreApi, auth, db, firebaseApp;
  var started = false;
  var disposed = false;
  var ownerUid = null;
  var activeUid = null;

  var LEGACY_KEYS = [
    "curtain-measure-form-v2", "khushfa-jobs-v1", "khushfa-fab-v1",
    "khushfa-cat-v1", "khushfa-wh-v1", "khushfa-whf-v1",
    "khushfa-inv-v1", "khushfa-invg-v1", "khushfa-wh-trash-v1",
    "khushfa-notified", "khushfa-lastbackup", "khushfa-printed",
    "khushfa-skm-v1", "khushfa-skg-v1", "khushfa-skv-v1",
    "khushfa-sks-v1", "khushfa-skp-v1", "khushfa-sync-meta",
    "khushfa-sync-conflicts", "khushfa_items_v1",
    "khushfa_warehouses_v1", "khushfa_fx_new_syp_v1"
  ];

  function showState(heading, detail, allowLogin, allowLogout) {
    title.textContent = heading;
    message.textContent = detail;
    form.hidden = !allowLogin;
    logoutButton.hidden = !allowLogout;
    if (allowLogin) passwordInput.value = "";
    if (allowLogin) renderTurnstile();
  }

  function renderTurnstile() {
    var mount = document.getElementById("khGateTurnstile");
    if (!mount || turnstileWidgetId !== null) return;
    if (!window.turnstile) {
      if (turnstileLoadAttempts++ < 40) window.setTimeout(renderTurnstile, 250);
      else errorBox.textContent = "تعذر تحميل اختبار الحماية. تحقق من الاتصال ثم أعد تحميل الصفحة.";
      return;
    }
    try {
      turnstileWidgetId = window.turnstile.render(mount, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: function (token) { turnstileToken = token; },
        "expired-callback": function () { turnstileToken = ""; },
        "error-callback": function () { turnstileToken = ""; }
      });
    } catch (error) {
      errorBox.textContent = "تعذر تحميل اختبار الحماية. أعد تحميل الصفحة.";
    }
  }

  function verifyTurnstile(token) {
    if (!TURNSTILE_VERIFY_URL) {
      return Promise.reject(new Error("إعداد التحقق الأمني لم يكتمل بعد. لم يتم تفعيل تسجيل الدخول."));
    }
    return fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token }),
      credentials: "omit",
      cache: "no-store"
    }).then(function (response) {
      if (!response.ok) throw new Error("فشل التحقق الأمني. حاول مجدداً.");
      return response.json();
    }).then(function (result) {
      if (!result || result.success !== true) throw new Error("لم يتم اجتياز التحقق الأمني.");
      return true;
    });
  }

  function installFreshOwnerStorage(uid) {
    var original = window.localStorage;
    var prefix = "khushfa:workspace-storage:v2:" + encodeURIComponent(uid) + ":";
    function keys() {
      var found = [];
      for (var i = 0; i < original.length; i++) {
        var key = original.key(i);
        if (key && key.indexOf(prefix) === 0) found.push(key);
      }
      return found;
    }
    var scoped = {
      get length() { return keys().length; },
      key: function (i) { var k = keys()[Number(i)]; return k === undefined ? null : k.slice(prefix.length); },
      getItem: function (key) { return original.getItem(prefix + String(key)); },
      setItem: function (key, value) { original.setItem(prefix + String(key), String(value)); },
      removeItem: function (key) { original.removeItem(prefix + String(key)); },
      clear: function () { keys().forEach(function (key) { original.removeItem(key); }); }
    };
    Object.defineProperty(scoped, "workspaceSession", {
      enumerable: false,
      value: Object.freeze({ uid: uid, workspaceId: uid, role: "owner" })
    });
    Object.defineProperty(window, "localStorage", {
      configurable: true, enumerable: true, value: Object.freeze(scoped)
    });
    window.KHUSHFA_WORKSPACE_SESSION = Object.freeze({ uid: uid, workspaceId: uid, role: "owner" });
    window.KHUSHFA_DB_PREFIX = "khushfa:workspace-db:v2:" + encodeURIComponent(uid) + ":";
  }

  function safeSegment(value) {
    return typeof value === "string" && value.trim() && !value.includes("/");
  }

  function installOwnerStorage(uid) {
    var original = window.localStorage;
    var prefix = "khushfa:workspace-storage:v1:" + encodeURIComponent(uid) + ":";
    var marker = prefix + "__legacy_owner_migration_v1__";
    var legacyOwnerMarker = "__khushfa_legacy_owner_uid_v1__";
    var legacyOwnerUid = original.getItem(legacyOwnerMarker);
    if (!legacyOwnerUid) {
      // Claim the shared legacy data once, so a second workspace cannot inherit it.
      original.setItem(legacyOwnerMarker, uid);
      legacyOwnerUid = uid;
    }
    window.KHUSHFA_LEGACY_OWNER_UID = legacyOwnerUid;
    if (legacyOwnerUid === uid && original.getItem(marker) !== "done") {
      LEGACY_KEYS.forEach(function (key) {
        var target = prefix + key;
        if (original.getItem(target) === null) {
          var value = original.getItem(key);
          if (value !== null) original.setItem(target, value);
        }
      });
      original.setItem(marker, "done");
    }
    function keys() {
      var found = [];
      for (var i = 0; i < original.length; i++) {
        var key = original.key(i);
        if (key && key.indexOf(prefix) === 0) found.push(key);
      }
      return found;
    }
    var scoped = {
      get length() { return keys().length; },
      key: function (i) { var k = keys()[Number(i)]; return k === undefined ? null : k.slice(prefix.length); },
      getItem: function (key) { return original.getItem(prefix + String(key)); },
      setItem: function (key, value) { original.setItem(prefix + String(key), String(value)); },
      removeItem: function (key) { original.removeItem(prefix + String(key)); },
      clear: function () { keys().forEach(function (key) { original.removeItem(key); }); }
    };
    Object.defineProperty(scoped, "workspaceSession", {
      enumerable: false,
      value: Object.freeze({ uid: uid, workspaceId: uid, role: "owner" })
    });
    Object.defineProperty(window, "localStorage", {
      configurable: true, enumerable: true, value: Object.freeze(scoped)
    });
    window.KHUSHFA_WORKSPACE_SESSION = Object.freeze({ uid: uid, workspaceId: uid, role: "owner" });
  }

  async function discoverWorkspace(user) {
    var uid = user && user.uid;
    if (!safeSegment(uid)) throw new Error("تعذر التحقق من هوية الحساب.");
    // Manager access follows the current stores/{storeId}/members model.
    var ownRef = firestoreApi.doc(db, "stores", uid, "members", uid);
    var ownSnap = await firestoreApi.getDoc(ownRef);
    if (ownSnap.exists()) {
      var manager = ownSnap.data();
      var authEmail = user && typeof user.email === "string" ? user.email.trim().toLowerCase() : "";
      var memberEmail = manager && typeof manager.email === "string" ? manager.email.trim().toLowerCase() : "";
      if (manager && user.emailVerified === true && manager.uid === uid &&
          authEmail && memberEmail === authEmail &&
          manager.role === "manager" && manager.active === true) {
        return { role: "owner", workspaceId: uid, storeRole: "manager" };
      }
      throw new Error("حساب المدير غير نشط أو أن بيانات عضويته غير صحيحة.");
    }
    // Employee store locator is only a pointer. Authorization always comes
    // from the matching stores/{storeId}/members/{uid} document.
    if (user.emailVerified === true && typeof user.email === "string" && user.email.trim()) {
      var locatorRef = firestoreApi.doc(db, "users", uid, "storeAccess", "current");
      var locatorSnap = await firestoreApi.getDoc(locatorRef);
      if (locatorSnap.exists()) {
        var locator = locatorSnap.data();
        if (!locator || !safeSegment(locator.storeId) || locator.storeId.trim() !== locator.storeId) {
          throw new Error("بيانات ربط متجر الموظف غير صالحة. راجع المدير.");
        }
        var storeId = locator.storeId;
        var storeMemberSnap = await firestoreApi.getDoc(
          firestoreApi.doc(db, "stores", storeId, "members", uid)
        );
        if (!storeMemberSnap.exists()) throw new Error("عضوية الموظف في المتجر غير موجودة.");
        var storeMember = storeMemberSnap.data();
        var authEmail = user.email.trim().toLowerCase();
        var memberEmail = storeMember && typeof storeMember.email === "string"
          ? storeMember.email.trim().toLowerCase() : "";
        if (!storeMember || storeMember.uid !== uid || memberEmail !== authEmail ||
            storeMember.role !== "employee" || storeMember.active !== true) {
          throw new Error("عضوية الموظف غير نشطة أو لا تطابق الحساب الموثّق.");
        }
        return { role: "employee", workspaceId: storeId };
      }

      // Legacy verified owner access is retained only when no employee
      // locator exists. A present but invalid locator never falls back.
      return { role: "owner", workspaceId: uid };
    }

    throw new Error("يجب توثيق البريد الإلكتروني وربط الحساب بعضوية متجر نشطة.");
  }

  function loadScript(path) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = path;
      script.onload = resolve;
      script.onerror = function () { reject(new Error("تعذر تحميل " + path)); };
      document.body.appendChild(script);
    });
  }


  function openWorkspaceDb(name, storeName, keyPath) {
    return new Promise(function (resolve, reject) {
      var request = indexedDB.open(name, 1);
      request.onupgradeneeded = function () {
        if (!request.result.objectStoreNames.contains(storeName)) {
          request.result.createObjectStore(storeName, keyPath ? { keyPath: keyPath } : undefined);
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error("تعذر فتح قاعدة بيانات مساحة العمل.")); };
    });
  }

  async function migrateLegacyStore(uid, baseName, storeName, keyPath) {
    var prefix = "khushfa:workspace-db:v1:" + encodeURIComponent(uid) + ":";
    var targetName = prefix + baseName;
    var source = await openWorkspaceDb(baseName, storeName, keyPath);
    var target = await openWorkspaceDb(targetName, storeName, keyPath);
    try {
      if (!source.objectStoreNames.contains(storeName) || !target.objectStoreNames.contains(storeName)) return;
      var sourceTx = source.transaction(storeName, "readonly");
      var sourceStore = sourceTx.objectStore(storeName);
      var values = await new Promise(function (resolve, reject) {
        var get = sourceStore.getAll();
        var keys = sourceStore.getAllKeys();
        var data, ids, done = 0;
        function finish() { if (++done === 2) resolve({ values: data, keys: ids }); }
        get.onsuccess = function () { data = get.result || []; finish(); };
        keys.onsuccess = function () { ids = keys.result || []; finish(); };
        get.onerror = keys.onerror = function () { reject(get.error || keys.error || new Error("تعذر قراءة البيانات القديمة.")); };
      });
      if (values.values.length) {
        await new Promise(function (resolve, reject) {
          var tx = target.transaction(storeName, "readwrite");
          var store = tx.objectStore(storeName);
          var existingKeys = store.getAllKeys();
          existingKeys.onsuccess = function () {
            // Never overwrite a workspace database that already contains user data.
            if (existingKeys.result && existingKeys.result.length === 0) {
              values.values.forEach(function (value, index) {
                if (keyPath) store.put(value);
                else store.put(value, values.keys[index]);
              });
            }
          };
          existingKeys.onerror = function () {
            try { tx.abort(); } catch (_) {}
          };
          tx.oncomplete = resolve;
          tx.onerror = tx.onabort = function () { reject(tx.error || existingKeys.error || new Error("تعذر نقل بيانات قاعدة مساحة العمل.")); };
        });
      }
    } finally {
      source.close();
      target.close();
    }
    return targetName;
  }

  async function prepareWorkspaceDatabases(uid) {
    var prefix = "khushfa:workspace-db:v1:" + encodeURIComponent(uid) + ":";
    var marker = "__khushfa_idb_migration_v1__";
    window.KHUSHFA_DB_PREFIX = prefix;
    if (window.localStorage.getItem(marker) === "done") return;
    // Legacy IndexedDB is shared and may be copied into only its claimed owner workspace.
    if (window.KHUSHFA_LEGACY_OWNER_UID === uid) {
      await migrateLegacyStore(uid, "khushfa-measure", "photos", null);
      await migrateLegacyStore(uid, "khushfa-sofa", "scenes", "id");
    }
    window.localStorage.setItem(marker, "done");
  }

  async function startOwnerApp(uid, user) {
    if (started || disposed) return;
    if (!safeSegment(uid)) throw new Error("تعذر التحقق من هوية المدير.");
    ownerUid = uid;
    if (mode === "warehouse") {
      installOwnerStorage(uid);
      await prepareWorkspaceDatabases(uid);
    } else {
      // New manager starts empty; legacy localStorage and IndexedDB remain untouched.
      installFreshOwnerStorage(uid);
    }
    var managerSession = Object.freeze({
      uid: uid, storeId: uid, role: "manager",
      email: user && typeof user.email === "string" ? user.email : "",
      emailVerified: !!(user && user.emailVerified === true)
    });
    window.KHUSHFA_STORE_MANAGER_SESSION = managerSession;
    window.KHUSHFA_STORES_PRODUCTION_OPENING_STOCKTAKE = await import("../workers/employee-gateway/src/stores-production-deployed-opening-stocktake.mjs");
    window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_STOCK_PURCHASE = await import("../workers/employee-gateway/src/stores-production-deployed-stock-purchase.mjs");
    window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_STOCK_MOVEMENTS = await import("../workers/employee-gateway/src/stores-production-deployed-stock-movements.mjs");
    window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_WAREHOUSE_TRANSFER = await import("../workers/employee-gateway/src/stores-production-deployed-warehouse-transfer.mjs");
    window.KHUSHFA_STORES_CATALOG = await import("../workers/employee-gateway/src/stores-catalog.mjs");
    window.KHUSHFA_STORES_PRODUCTION_CATALOG = await import("../workers/employee-gateway/src/stores-production-catalog.mjs");
    window.KHUSHFA_STORES_PRODUCTION_CATALOG_READER = await import("../workers/employee-gateway/src/stores-production-catalog-reader.mjs");
    window.KHUSHFA_STORES_PRODUCTION_INVENTORY_CATALOG_READER = await import("../workers/employee-gateway/src/stores-production-inventory-catalog-reader.mjs");
    window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_SALE = await import("../workers/employee-gateway/src/stores-production-deployed-sale.mjs");
    window.KHUSHFA_STORES_PRODUCTION_DEPLOYED_SALE_REVERSAL = await import("../workers/employee-gateway/src/stores-production-deployed-sale-reversal.mjs");
    window.KHUSHFA_STORES_PRODUCTION_SALE_READER = await import("../workers/employee-gateway/src/stores-production-sale-reader.mjs");
    window.KHUSHFA_STORES_PRODUCTION_SALE_PRICE_EDIT = await import("../workers/employee-gateway/src/stores-production-sale-price-edit-firestore.mjs");
    window.KHUSHFA_STORES_SALE = await import("../workers/employee-gateway/src/stores-sale-firestore.mjs");
    window.KHUSHFA_STORES_SALE_PRICE_EDIT = await import("../workers/employee-gateway/src/stores-sale-price-edit-firestore.mjs");
    window.KHUSHFA_STORES_PRODUCTION_PRICE_RECONCILIATION = await import("../workers/employee-gateway/src/stores-production-sale-price-reconciliation-firestore.mjs");
    window.KHUSHFA_STORES_CUSTOMER_ACCOUNTS = await import("../workers/employee-gateway/src/stores-customer-account-firestore.mjs");
    window.KHUSHFA_STORES_EMPLOYEE_MEMBERS = await import("../workers/employee-gateway/src/stores-employee-membership-firestore.mjs");
    window.KHUSHFA_STORES_EMPLOYEE_INVITES = await import("../workers/employee-gateway/src/stores-employee-invitation-firestore.mjs");
    window.KHUSHFA_FIREBASE = Object.freeze({
      firestoreApi: firestoreApi, db: db,
      session: window.KHUSHFA_WORKSPACE_SESSION,
      managerSession: managerSession
    });
    var scripts = mode === "warehouse" ? ["khushfa-wh-sales.js"] : [
      "js/measurement-utils.js",
      "js/manager-app.js",
      "js/manager-customer-accounts.js",
      "js/manager-sale-requests.js",
      "js/manager-sales.js",
      "js/manager-sale-price-reconciliation.js"
    ];
    for (var i = 0; i < scripts.length; i++) {
      await loadScript(scripts[i]);
      if (scripts[i] === "js/manager-app.js" && typeof window.KhushfaManagerApp !== "object") {
        throw new Error("تم تحميل واجهة المدير لكن لم تكتمل تهيئتها.");
      }
    }
    started = true;
    appRoot.hidden = false;
    gate.hidden = true;
  }

  async function startEmployeeApp(user, membership) {
    if (started || disposed) return;
    if (!safeSegment(user.uid) || !safeSegment(membership.workspaceId) ||
        user.emailVerified !== true || typeof user.email !== "string" || !user.email.trim()) {
      throw new Error("تعذر التحقق من عضوية الموظف في المتجر.");
    }
    var session = Object.freeze({
      uid: user.uid, workspaceId: membership.workspaceId, storeId: membership.workspaceId,
      role: "employee", email: user.email, emailVerified: true
    });
    window.KHUSHFA_WORKSPACE_SESSION = session;
    window.KHUSHFA_STORE_EMPLOYEE_SESSION = session;
    window.KHUSHFA_STORES_SALE_PRICE_EDIT = await import("../workers/employee-gateway/src/stores-production-sale-price-edit-firestore.mjs");
    window.KHUSHFA_FIREBASE = Object.freeze({ firestoreApi: firestoreApi, db: db, session: session });
    await loadScript("js/employee-app.js");
    await loadScript("js/employee-request-history.js");
    await loadScript("js/employee-invoice-prices.js");
    if (disposed) return;
    started = true;
    appRoot.hidden = false;
    gate.hidden = true;
  }

  async function handleUser(user) {
    if (disposed) return;
    if (activeUid && user && user.uid !== activeUid) {
      disposed = true;
      window.location.reload();
      return;
    }
    if (!user) {
      if (activeUid || ownerUid) {
        disposed = true;
        window.location.reload();
        return;
      }
      showState("تسجيل الدخول", "أدخل بيانات حسابك للمتابعة. لن تُحمّل بيانات التطبيق قبل التحقق من الصلاحية.", true);
      return;
    }
    showState("التحقق من الصلاحيات", "يتم التحقق من عضوية الحساب ومساحة العمل قبل فتح أي بيانات.", false);
    try {
      var inviteParams = new URLSearchParams(window.location.search);
      var inviteStore = inviteParams.get("inviteStore");
      var inviteId = inviteParams.get("inviteId");
      if (inviteStore || inviteId) {
        if (!inviteStore || !inviteId || user.emailVerified !== true) {
          throw new Error("رابط الدعوة غير مكتمل أو يجب توثيق البريد الإلكتروني أولاً.");
        }
        var acceptanceModule = await import("../workers/employee-gateway/src/stores-employee-invitation-acceptance-firestore.mjs");
        var acceptanceService = acceptanceModule.createStoresEmployeeInvitationAcceptanceService(firestoreApi, db, user);
        await acceptanceService.acceptInvite({ storeId: inviteStore, inviteId: inviteId });
        window.history.replaceState({}, "", window.location.pathname + window.location.hash);
      }
      var membership = await discoverWorkspace(user);
      if (disposed) return;
      activeUid = user.uid;
      if (membership.role === "owner") {
        await startOwnerApp(user.uid, user);
        return;
      }
      await startEmployeeApp(user, membership);
    } catch (error) {
      showState("تعذر السماح بالدخول", error && error.message ? error.message : "فشل التحقق من عضوية الحساب.", false, true);
    }
  }

  async function initialize() {
    try {
      var modules = await Promise.all([
        import(FIREBASE_BASE + "firebase-app.js"),
        import(FIREBASE_BASE + "firebase-auth.js"),
        import(FIREBASE_BASE + "firebase-firestore.js")
      ]);
      var appApi = modules[0];
      authApi = modules[1];
      firestoreApi = modules[2];
      firebaseApp = appApi.getApps().length ? appApi.getApp() : appApi.initializeApp(CFG);
      auth = authApi.getAuth(firebaseApp);
      db = firestoreApi.getFirestore(firebaseApp);
      authApi.onAuthStateChanged(auth, function (user) { void handleUser(user); });
    } catch (error) {
      showState("تعذر الاتصال بخدمة الدخول", "تحقق من الاتصال بالإنترنت ثم أعد تحميل الصفحة. " + (error && error.message ? error.message : ""), false);
    }
  }

  logoutButton.addEventListener("click", function () {
    logoutButton.disabled = true;
    authApi.signOut(auth).catch(function () {
      logoutButton.disabled = false;
      errorBox.textContent = "تعذر تسجيل الخروج. أعد تحميل الصفحة وحاول مجدداً.";
    });
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    errorBox.textContent = "";
    submit.disabled = true;
    var token = turnstileToken;
    if (!token) {
      errorBox.textContent = "أكمل اختبار الحماية أولاً.";
      submit.disabled = false;
      return;
    }
    verifyTurnstile(token)
      .then(function () {
        return authApi.signInWithEmailAndPassword(auth, emailInput.value.trim(), passwordInput.value);
      })
      .catch(function (error) {
        errorBox.textContent = error && error.code && /invalid-credential|wrong-password|user-not-found/.test(error.code)
          ? "البريد الإلكتروني أو كلمة المرور غير صحيحة."
          : (error && error.message ? error.message : "تعذر تسجيل الدخول.");
      })
      .finally(function () {
        turnstileToken = "";
        if (window.turnstile && turnstileWidgetId !== null) window.turnstile.reset(turnstileWidgetId);
        submit.disabled = false;
      });
  });

  if (registerButton) {
    registerButton.addEventListener("click", async function () {
      errorBox.textContent = "";
      var params = new URLSearchParams(window.location.search);
      if (!params.get("inviteStore") || !params.get("inviteId")) {
        errorBox.textContent = "إنشاء حساب الموظف متاح من رابط دعوة صادر عن المدير فقط.";
        return;
      }
      var email = emailInput.value.trim();
      var password = passwordInput.value;
      if (!email || !password) {
        errorBox.textContent = "أدخل البريد الإلكتروني وكلمة المرور أولاً.";
        return;
      }
      registerButton.disabled = true;
      try {
        var credential = await authApi.createUserWithEmailAndPassword(auth, email, password);
        await authApi.sendEmailVerification(credential.user);
        await authApi.signOut(auth);
        errorBox.textContent = "تم إنشاء الحساب وإرسال رسالة توثيق البريد. افتح الرسالة ثم ارجع إلى رابط الدعوة وسجّل الدخول.";
      } catch (error) {
        errorBox.textContent = error && error.code === "auth/email-already-in-use"
          ? "هذا البريد مسجل مسبقاً. استخدم تسجيل الدخول بدلاً من إنشاء حساب جديد."
          : (error && error.message ? error.message : "تعذر إنشاء الحساب.");
      } finally {
        registerButton.disabled = false;
      }
    });
  }

  showState("التحقق من الحساب", "يتم التحقق من صلاحية الدخول قبل تحميل بيانات التطبيق.", false);
  void initialize();
})();