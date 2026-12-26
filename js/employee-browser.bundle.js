"use strict";
(() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __commonJS = (cb, mod) => function __require() {
    try {
      return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    } catch (e) {
      throw mod = 0, e;
    }
  };

  // js/firebase-singleton-bridge.js
  var require_firebase_singleton_bridge = __commonJS({
    "js/firebase-singleton-bridge.js"(exports, module) {
      (function(root) {
        "use strict";
        function create(options) {
          options = options || {};
          if (!options.config || typeof options.config.projectId !== "string" || !options.config.projectId)
            throw new TypeError("Firebase config with projectId required");
          if (typeof options.loadModules !== "function")
            throw new TypeError("loadModules callback required");
          var config = Object.freeze(Object.assign({}, options.config));
          var promise = null;
          function sameProject(app) {
            return !!(app && app.options && app.options.projectId === config.projectId);
          }
          function initialize() {
            if (promise) return promise;
            promise = Promise.resolve().then(options.loadModules).then(function(modules) {
              if (!modules || !modules.app || !modules.auth || !modules.firestore)
                throw new Error("Firebase App, Auth and Firestore modules are required");
              var A = modules.app, H = modules.auth, F = modules.firestore;
              var apps = typeof A.getApps === "function" ? A.getApps() : [];
              var app;
              if (apps.length) {
                app = apps.find(function(item) {
                  return item && item.name === "[DEFAULT]";
                }) || null;
                if (!app) throw new Error("A named Firebase app exists; refusing to create an ambiguous default app");
                if (!sameProject(app)) throw new Error("Existing Firebase app belongs to a different project");
              } else {
                app = A.initializeApp(config);
              }
              var auth = H.getAuth(app), db;
              try {
                if (typeof F.initializeFirestore !== "function" || typeof F.persistentLocalCache !== "function" || typeof F.persistentMultipleTabManager !== "function")
                  throw new Error("Persistent Firestore cache API unavailable");
                db = F.initializeFirestore(app, {
                  localCache: F.persistentLocalCache({
                    tabManager: F.persistentMultipleTabManager()
                  })
                });
              } catch (cacheError) {
                db = F.getFirestore(app);
              }
              return Object.freeze({
                app,
                auth,
                db,
                appSdk: A,
                authSdk: H,
                firestoreSdk: F,
                projectId: config.projectId
              });
            }).catch(function(error) {
              throw error;
            });
            return promise;
          }
          return Object.freeze({ initialize, projectId: config.projectId });
        }
        root.KHFirebaseSingletonBridge = Object.freeze({ create });
        if (typeof module !== "undefined" && module.exports) module.exports = root.KHFirebaseSingletonBridge;
      })(typeof window !== "undefined" ? window : exports);
    }
  });

  // js/firebase-sdk-module-loader.js
  var require_firebase_sdk_module_loader = __commonJS({
    "js/firebase-sdk-module-loader.js"(exports, module) {
      (function(root) {
        "use strict";
        var FILES = Object.freeze({
          app: "firebase-app.js",
          auth: "firebase-auth.js",
          firestore: "firebase-firestore.js"
        });
        function create(options) {
          options = options || {};
          if (typeof options.importModule !== "function") throw new TypeError("importModule callback required");
          var approvedBase = "https://www.gstatic.com/firebasejs/10.12.2";
          var suppliedBase = String(options.baseUrl || approvedBase).replace(/\/+$/, "");
          if (suppliedBase !== approvedBase)
            throw new Error("UNAPPROVED_FIREBASE_SDK_BASE_URL");
          var base = approvedBase + "/";
          var promise = null;
          function load() {
            if (promise) return promise;
            promise = Promise.all([
              options.importModule(base + FILES.app),
              options.importModule(base + FILES.auth),
              options.importModule(base + FILES.firestore)
            ]).then(function(modules) {
              var result = { app: modules[0], auth: modules[1], firestore: modules[2] };
              if (!result.app || typeof result.app.initializeApp !== "function" || !result.auth || typeof result.auth.getAuth !== "function" || !result.firestore || typeof result.firestore.getFirestore !== "function")
                throw new Error("FIREBASE_SDK_MODULE_SHAPE_INVALID");
              return Object.freeze(result);
            });
            return promise;
          }
          return Object.freeze({ load });
        }
        root.KHFirebaseSdkModuleLoader = Object.freeze({ create, files: FILES });
        if (typeof module !== "undefined" && module.exports) module.exports = root.KHFirebaseSdkModuleLoader;
      })(typeof window !== "undefined" ? window : exports);
    }
  });

  // js/employee-invitations.js
  var require_employee_invitations = __commonJS({
    "js/employee-invitations.js"(exports, module) {
      (function(root) {
        "use strict";
        var MAX_AGE_MS = 30 * 24 * 60 * 60 * 1e3;
        function fail(code) {
          var e = new Error(code);
          e.code = code;
          throw e;
        }
        function email(value) {
          if (typeof value !== "string") fail("invalid-email");
          var v = value.trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail("invalid-email");
          return v;
        }
        function time(value) {
          var n = value instanceof Date ? value.getTime() : Number(value);
          if (!Number.isFinite(n)) fail("invalid-time");
          return n;
        }
        function createInvitation(input) {
          if (!input || typeof input.storeId !== "string" || !input.storeId.trim()) fail("missing-store-id");
          if (typeof input.managerUid !== "string" || !input.managerUid.trim()) fail("missing-manager-uid");
          if (input.managerActive !== true || input.managerRole !== "manager") fail("manager-required");
          if (typeof input.inviteId !== "string" || !input.inviteId.trim()) fail("missing-invite-id");
          var now = time(input.now), expires = now + MAX_AGE_MS;
          return Object.freeze({
            storeId: input.storeId,
            inviteId: input.inviteId,
            record: Object.freeze({
              email: email(input.email),
              role: "employee",
              status: "pending",
              createdAt: now,
              createdBy: input.managerUid,
              expiresAt: expires
            })
          });
        }
        function prepareAcceptance(input) {
          if (!input || !input.user || typeof input.user.uid !== "string" || !input.user.uid.trim()) fail("auth-required");
          if (input.user.emailVerified !== true) fail("email-not-verified");
          if (typeof input.storeId !== "string" || !input.storeId.trim()) fail("missing-store-id");
          if (typeof input.inviteId !== "string" || !input.inviteId.trim()) fail("missing-invite-id");
          var inv = input.invitation;
          if (!inv || typeof inv !== "object") fail("invitation-not-found");
          if (inv.status !== "pending") fail("invitation-not-pending");
          var invited = email(inv.email), actual = email(input.user.email);
          if (invited !== actual) fail("invitation-email-mismatch");
          var now = time(input.now), expires = time(inv.expiresAt);
          if (expires <= now) fail("invitation-expired");
          if (expires - now > MAX_AGE_MS) fail("invitation-expiry-invalid");
          return Object.freeze({
            storeId: input.storeId,
            inviteId: input.inviteId,
            memberUid: input.user.uid,
            inviteUpdate: Object.freeze({
              status: "accepted",
              acceptedBy: input.user.uid,
              acceptedAt: now
            }),
            membershipCreate: Object.freeze({
              uid: input.user.uid,
              email: invited,
              role: "employee",
              active: true,
              inviteId: input.inviteId,
              createdAt: now
            }),
            atomic: true
          });
        }
        var api = Object.freeze({
          maxAgeMs: MAX_AGE_MS,
          normalizeEmail: email,
          createInvitation,
          prepareAcceptance
        });
        root.KHEmployeeInvitations = api;
        if (typeof module !== "undefined" && module.exports) module.exports = api;
      })(typeof window !== "undefined" ? window : exports);
    }
  });

  // js/employee-auth-controller.js
  var require_employee_auth_controller = __commonJS({
    "js/employee-auth-controller.js"(exports, module) {
      "use strict";
      var { normalizeEmail } = require_employee_invitations();
      function createEmployeeAuthController(options) {
        options = options || {};
        const { auth, authSdk } = options;
        if (!auth || !authSdk) throw new TypeError("auth and authSdk are required");
        for (const name of ["signInWithEmailAndPassword", "createUserWithEmailAndPassword", "sendEmailVerification", "reload", "signOut"]) {
          if (typeof authSdk[name] !== "function") throw new TypeError("authSdk." + name + " is required");
        }
        for (const name of ["resolveStoreId", "resolveMembership", "createInvitationAdapter", "onState"]) {
          if (typeof options[name] !== "function") throw new TypeError(name + " callback is required");
        }
        const inviteContext = options.inviteContext || null;
        let generation = 0;
        let unsubscribe = null;
        let pendingUid = null;
        let pendingPromise = null;
        let current = Object.freeze({ state: "idle", uid: null, role: null, storeId: null, session: null, error: null });
        function publish(state, user, session, error) {
          current = Object.freeze({
            state,
            uid: user && user.uid || null,
            role: session && session.role || null,
            storeId: session && session.storeId || null,
            session: session || null,
            error: error ? String(error.code || error.message || error) : null
          });
          options.onState(current);
          return current;
        }
        function validMembership(user, storeId, member) {
          if (!member || member.uid !== user.uid || normalizeEmail(member.email) !== normalizeEmail(user.email) || member.active !== true || member.role !== "manager" && member.role !== "employee") return false;
          if (member.role === "manager" && storeId !== user.uid) return false;
          return true;
        }
        async function authorizeOnce(user, ticket) {
          publish("checking-email", user, null);
          await authSdk.reload(user);
          if (ticket !== generation) return current;
          const refreshed = auth.currentUser || null;
          if (!refreshed || refreshed.uid !== user.uid) {
            return publish("access-denied", user, null, "AUTH_SESSION_MISMATCH");
          }
          if (refreshed.emailVerified !== true) return publish("email-unverified", refreshed, null);
          if (!refreshed.email) return publish("access-denied", refreshed, null, "AUTH_EMAIL_REQUIRED");
          publish("checking-membership", refreshed, null);
          const storeId = await options.resolveStoreId(refreshed, inviteContext);
          if (ticket !== generation) return current;
          if (typeof storeId !== "string" || !storeId.trim()) {
            return publish("store-id-required", refreshed, null);
          }
          let member = await options.resolveMembership(refreshed, storeId);
          if (ticket !== generation) return current;
          if (!member && inviteContext && inviteContext.storeId === storeId && typeof inviteContext.inviteId === "string" && inviteContext.inviteId.trim()) {
            publish("accepting-invitation", refreshed, null);
            const adapter = options.createInvitationAdapter(refreshed, storeId);
            await adapter.acceptInvite({ storeId, inviteId: inviteContext.inviteId });
            if (ticket !== generation) return current;
            member = await options.resolveMembership(refreshed, storeId);
            if (ticket !== generation) return current;
          }
          if (!validMembership(refreshed, storeId, member)) {
            return publish("access-denied", refreshed, null, "ACTIVE_MEMBERSHIP_REQUIRED");
          }
          const session = Object.freeze({
            uid: refreshed.uid,
            email: normalizeEmail(refreshed.email),
            storeId,
            role: member.role,
            emailVerified: true,
            membershipActive: true,
            legacyManager: member.legacyManager === true
          });
          if (typeof options.onAuthorized === "function") await options.onAuthorized(session);
          if (ticket !== generation) return current;
          return publish("ready", refreshed, session);
        }
        function authorize(user) {
          if (!user || !user.uid) {
            generation++;
            pendingUid = null;
            pendingPromise = null;
            return Promise.resolve(publish("signed-out", null, null));
          }
          if (pendingUid === user.uid && pendingPromise) return pendingPromise;
          const ticket = ++generation;
          pendingUid = user.uid;
          pendingPromise = authorizeOnce(user, ticket).catch((error) => {
            if (ticket !== generation) return current;
            return publish("error", user, null, error);
          }).finally(() => {
            if (pendingUid === user.uid && ticket === generation) {
              pendingUid = null;
              pendingPromise = null;
            }
          });
          return pendingPromise;
        }
        async function signIn(email, password) {
          if (typeof email !== "string" || !email.trim() || typeof password !== "string" || !password) throw new Error("EMAIL_AND_PASSWORD_REQUIRED");
          publish("signing-in", null, null);
          const credential = await authSdk.signInWithEmailAndPassword(auth, normalizeEmail(email), password);
          return authorize(credential && credential.user || auth.currentUser);
        }
        async function createManagerAccount(email, password) {
          if (inviteContext) throw new Error("MANAGER_SETUP_NOT_AVAILABLE_FROM_EMPLOYEE_INVITATION");
          if (typeof email !== "string" || !email.trim() || typeof password !== "string" || password.length < 6) {
            throw new Error("VALID_EMAIL_AND_PASSWORD_REQUIRED");
          }
          const normalized = normalizeEmail(email);
          publish("creating-manager-account", null, null);
          const credential = await authSdk.createUserWithEmailAndPassword(auth, normalized, password);
          const user = credential && credential.user || auth.currentUser;
          if (!user || !user.uid || normalizeEmail(user.email) !== normalized) {
            throw new Error("MANAGER_AUTH_ACCOUNT_REQUIRED");
          }
          await authSdk.sendEmailVerification(user);
          return publish("verification-sent", user, null);
        }
        async function createEmployeeAccount(email, password) {
          if (!inviteContext || typeof inviteContext.storeId !== "string" || typeof inviteContext.inviteId !== "string") throw new Error("VALID_EMPLOYEE_INVITATION_REQUIRED");
          if (typeof email !== "string" || !email.trim() || typeof password !== "string" || password.length < 6) {
            throw new Error("VALID_EMAIL_AND_PASSWORD_REQUIRED");
          }
          const normalized = normalizeEmail(email);
          publish("creating-employee-account", null, null);
          const credential = await authSdk.createUserWithEmailAndPassword(auth, normalized, password);
          const user = credential && credential.user || auth.currentUser;
          if (!user || !user.uid) throw new Error("EMPLOYEE_AUTH_ACCOUNT_REQUIRED");
          await authSdk.sendEmailVerification(user);
          publish("verification-sent", user, null);
          return current;
        }
        async function resetPassword(email) {
          if (typeof email !== "string" || !email.trim()) throw new Error("EMAIL_REQUIRED_FOR_PASSWORD_RESET");
          if (typeof authSdk.sendPasswordResetEmail !== "function") throw new Error("PASSWORD_RESET_NOT_AVAILABLE");
          await authSdk.sendPasswordResetEmail(auth, normalizeEmail(email));
          return publish("password-reset-sent", null, null);
        }
        async function resendVerification() {
          const user = auth.currentUser;
          if (!user || !user.uid) throw new Error("AUTH_REQUIRED");
          if (user.emailVerified === true) return authorize(user);
          await authSdk.sendEmailVerification(user);
          return publish("verification-sent", user, null);
        }
        async function refreshVerification() {
          const user = auth.currentUser;
          if (!user || !user.uid) throw new Error("AUTH_REQUIRED");
          await authSdk.reload(user);
          const refreshed = auth.currentUser || user;
          return authorize(refreshed);
        }
        async function signOut() {
          generation++;
          pendingUid = null;
          pendingPromise = null;
          await authSdk.signOut(auth);
          return publish("signed-out", null, null);
        }
        function start() {
          if (unsubscribe) return;
          if (typeof authSdk.onAuthStateChanged !== "function") {
            throw new TypeError("authSdk.onAuthStateChanged is required to start");
          }
          let initialAuthState = true;
          publish("waiting-auth", null, null);
          unsubscribe = authSdk.onAuthStateChanged(auth, (user) => {
            if (initialAuthState) {
              initialAuthState = false;
              publish(user ? "idle" : "signed-out", null, null);
              return;
            }
            authorize(user);
          });
        }
        function stop() {
          generation++;
          pendingUid = null;
          pendingPromise = null;
          if (unsubscribe) {
            unsubscribe();
            unsubscribe = null;
          }
          return publish("stopped", null, null);
        }
        return Object.freeze({
          start,
          stop,
          signIn,
          createEmployeeAccount,
          createManagerAccount,
          resetPassword,
          resendVerification,
          refreshVerification,
          signOut,
          authorize,
          status: () => current
        });
      }
      module.exports = { createEmployeeAuthController };
    }
  });

  // js/employee-invitation-firestore-adapter.js
  var require_employee_invitation_firestore_adapter = __commonJS({
    "js/employee-invitation-firestore-adapter.js"(exports, module) {
      "use strict";
      var { createInvitation, prepareAcceptance, normalizeEmail } = require_employee_invitations();
      function requiredString(value, code) {
        if (typeof value !== "string" || !value.trim() || value.includes("/")) {
          throw new Error(code);
        }
        return value.trim();
      }
      function createEmployeeInvitationFirestoreAdapter(options) {
        options = options || {};
        const { db, auth, sdk, session } = options;
        if (!db || !auth || !sdk) throw new TypeError("db, auth and sdk are required");
        for (const name of ["doc", "getDoc", "collection", "getDocs", "runTransaction", "Timestamp"]) {
          if (!sdk[name]) throw new TypeError("sdk." + name + " is required");
        }
        const managerSessionReady = !!(session && session.role === "manager" && session.uid && session.storeId && session.uid === session.storeId && session.emailVerified === true && session.membershipActive === true);
        const now = typeof options.now === "function" ? options.now : Date.now;
        function assertManagerSession() {
          if (!managerSessionReady) throw new Error("ACTIVE_STORE_MANAGER_SESSION_REQUIRED");
          if (typeof options.createId !== "function") throw new Error("INVITE_ID_GENERATOR_REQUIRED");
        }
        function assertManagerAuth() {
          assertManagerSession();
          const user = auth.currentUser;
          if (!user || user.uid !== session.uid) throw new Error("AUTH_SESSION_MISMATCH");
          if (user.emailVerified !== true) throw new Error("AUTH_EMAIL_UNVERIFIED");
          if (normalizeEmail(user.email) !== normalizeEmail(session.email)) {
            throw new Error("AUTH_EMAIL_MISMATCH");
          }
          return user;
        }
        function timestamp(ms) {
          return sdk.Timestamp.fromMillis(ms);
        }
        async function verifyManagerMembership() {
          const user = assertManagerAuth();
          if (session.legacyManager === true && session.storeId === user.uid) return user;
          const ref = sdk.doc(db, "stores", session.storeId, "members", user.uid);
          const snap = await sdk.getDoc(ref);
          if (!snap || snap.exists() !== true) throw new Error("MANAGER_MEMBERSHIP_NOT_FOUND");
          const member = snap.data();
          if (!member || member.uid !== user.uid || normalizeEmail(member.email) !== normalizeEmail(user.email) || member.role !== "manager" || member.active !== true) {
            throw new Error("ACTIVE_MANAGER_MEMBERSHIP_REQUIRED");
          }
          assertManagerAuth();
          return user;
        }
        async function createInvite(email) {
          const user = await verifyManagerMembership();
          const inviteId = requiredString(options.createId(), "INVITE_ID_REQUIRED");
          const currentTime = Number(now());
          const invitation = createInvitation({
            storeId: session.storeId,
            managerUid: user.uid,
            managerRole: "manager",
            managerActive: true,
            inviteId,
            email,
            now: currentTime
          });
          const inviteRef = sdk.doc(db, "stores", session.storeId, "invites", inviteId);
          await sdk.runTransaction(db, async (transaction) => {
            const existing = await transaction.get(inviteRef);
            if (existing && existing.exists()) throw new Error("INVITE_ID_ALREADY_EXISTS");
            assertManagerAuth();
            transaction.set(inviteRef, {
              ...invitation.record,
              createdAt: timestamp(invitation.record.createdAt),
              expiresAt: timestamp(invitation.record.expiresAt)
            });
          });
          return Object.freeze({
            storeId: session.storeId,
            inviteId,
            email: invitation.record.email,
            expiresAt: invitation.record.expiresAt
          });
        }
        async function acceptInvite(input) {
          input = input || {};
          const storeId = requiredString(input.storeId, "STORE_ID_REQUIRED");
          const inviteId = requiredString(input.inviteId, "INVITE_ID_REQUIRED");
          const user = auth.currentUser;
          if (!user || !user.uid) throw new Error("AUTH_REQUIRED");
          if (user.emailVerified !== true) throw new Error("EMAIL_NOT_VERIFIED");
          if (!user.email) throw new Error("AUTH_EMAIL_REQUIRED");
          const inviteRef = sdk.doc(db, "stores", storeId, "invites", inviteId);
          const memberRef = sdk.doc(db, "stores", storeId, "members", user.uid);
          const storeLinkRef = sdk.doc(db, "users", user.uid, "storeLinks", storeId);
          const currentTime = Number(now());
          return sdk.runTransaction(db, async (transaction) => {
            const inviteSnap = await transaction.get(inviteRef);
            const memberSnap = await transaction.get(memberRef);
            if (!inviteSnap || inviteSnap.exists() !== true) throw new Error("INVITATION_NOT_FOUND");
            if (memberSnap && memberSnap.exists()) throw new Error("MEMBERSHIP_ALREADY_EXISTS");
            const stored = inviteSnap.data();
            const expiresAt = stored.expiresAt && typeof stored.expiresAt.toMillis === "function" ? stored.expiresAt.toMillis() : stored.expiresAt;
            const prepared = prepareAcceptance({
              user,
              storeId,
              inviteId,
              invitation: { ...stored, expiresAt },
              now: currentTime
            });
            const acceptedAt = timestamp(prepared.inviteUpdate.acceptedAt);
            transaction.update(inviteRef, {
              ...prepared.inviteUpdate,
              acceptedAt
            });
            transaction.set(memberRef, {
              ...prepared.membershipCreate,
              createdAt: timestamp(prepared.membershipCreate.createdAt)
            });
            transaction.set(storeLinkRef, {
              storeId,
              role: "employee",
              active: true,
              createdAt: timestamp(prepared.membershipCreate.createdAt)
            });
            return Object.freeze({
              storeId,
              memberUid: user.uid,
              role: "employee",
              active: true,
              atomic: true
            });
          });
        }
        async function listEmployees() {
          await verifyManagerMembership();
          const result = await sdk.getDocs(sdk.collection(db, "stores", session.storeId, "members"));
          const employees = [];
          result.forEach((snap) => {
            const member = snap.data();
            if (member && member.role === "employee") {
              employees.push(Object.freeze({
                uid: snap.id,
                email: member.email,
                active: member.active === true,
                createdAt: member.createdAt || null
              }));
            }
          });
          return Object.freeze(employees);
        }
        async function setEmployeeActive(memberUid, active) {
          const user = await verifyManagerMembership();
          const uid = requiredString(memberUid, "MEMBER_UID_REQUIRED");
          if (typeof active !== "boolean") throw new Error("EMPLOYEE_ACTIVE_FLAG_REQUIRED");
          const memberRef = sdk.doc(db, "stores", session.storeId, "members", uid);
          await sdk.runTransaction(db, async (transaction) => {
            const snap = await transaction.get(memberRef);
            if (!snap || snap.exists() !== true) throw new Error("EMPLOYEE_MEMBERSHIP_NOT_FOUND");
            const member = snap.data();
            if (member.uid !== uid || member.role !== "employee") {
              throw new Error("EMPLOYEE_MEMBERSHIP_REQUIRED");
            }
            assertManagerAuth();
            transaction.update(memberRef, { active, updatedAt: timestamp(Number(now())) });
          });
          return Object.freeze({ uid, active, updatedBy: user.uid });
        }
        async function revokeInvite(inviteId) {
          await verifyManagerMembership();
          const id = requiredString(inviteId, "INVITE_ID_REQUIRED");
          const ref = sdk.doc(db, "stores", session.storeId, "invites", id);
          await sdk.runTransaction(db, async (transaction) => {
            const snap = await transaction.get(ref);
            if (!snap || snap.exists() !== true) throw new Error("INVITATION_NOT_FOUND");
            if (snap.data().status !== "pending") throw new Error("INVITATION_NOT_PENDING");
            assertManagerAuth();
            transaction.update(ref, {
              status: "revoked",
              revokedAt: timestamp(Number(now()))
            });
          });
          return Object.freeze({ inviteId: id, status: "revoked" });
        }
        return Object.freeze({
          verifyManagerMembership,
          createInvite,
          acceptInvite,
          listEmployees,
          setEmployeeActive,
          revokeInvite
        });
      }
      module.exports = { createEmployeeInvitationFirestoreAdapter };
    }
  });

  // js/employee-auth-firebase-adapter.js
  var require_employee_auth_firebase_adapter = __commonJS({
    "js/employee-auth-firebase-adapter.js"(exports, module) {
      "use strict";
      var { createEmployeeAuthController } = require_employee_auth_controller();
      var { createEmployeeInvitationFirestoreAdapter } = require_employee_invitation_firestore_adapter();
      function createEmployeeFirebaseAuthController2(options) {
        options = options || {};
        const { db, auth, authSdk, firestoreSdk } = options;
        if (!db || !auth || !authSdk || !firestoreSdk) {
          throw new TypeError("db, auth, authSdk and firestoreSdk are required");
        }
        for (const name of ["doc", "getDoc", "collection", "getDocs"]) {
          if (typeof firestoreSdk[name] !== "function") {
            throw new TypeError("firestoreSdk." + name + " is required");
          }
        }
        const resolveStoreId = options.resolveStoreId || (async (user, inviteContext) => {
          if (inviteContext && typeof inviteContext.storeId === "string" && inviteContext.storeId.trim()) return inviteContext.storeId;
          const managerRef = firestoreSdk.doc(db, "stores", user.uid, "members", user.uid);
          const managerSnap = await firestoreSdk.getDoc(managerRef);
          if (managerSnap && managerSnap.exists() === true) {
            const manager = managerSnap.data();
            if (manager && manager.uid === user.uid && manager.role === "manager") {
              return user.uid;
            }
          }
          const linksRef = firestoreSdk.collection(db, "users", user.uid, "storeLinks");
          const linksSnap = await firestoreSdk.getDocs(linksRef);
          const candidates = [];
          linksSnap.forEach((linkSnap) => {
            const link = linkSnap.data();
            if (link && link.active === true && typeof link.storeId === "string" && link.storeId.trim()) {
              candidates.push(link.storeId);
            }
          });
          const unique = [...new Set(candidates)];
          if (unique.length === 1) return unique[0];
          return unique.length === 0 && !inviteContext ? user.uid : null;
        });
        async function resolveMembership(user, storeId) {
          const current = auth.currentUser;
          if (!current || current.uid !== user.uid) throw new Error("AUTH_SESSION_MISMATCH");
          if (current.emailVerified !== true) throw new Error("AUTH_EMAIL_UNVERIFIED");
          const ref = firestoreSdk.doc(db, "stores", storeId, "members", user.uid);
          const snap = await firestoreSdk.getDoc(ref);
          if (!snap || snap.exists() !== true) {
            if (storeId === user.uid) {
              return {
                uid: user.uid,
                email: user.email,
                role: "manager",
                active: true,
                legacyManager: true
              };
            }
            return null;
          }
          const member = snap.data();
          return member && typeof member === "object" ? member : null;
        }
        function createInvitationAdapter(user, storeId) {
          return createEmployeeInvitationFirestoreAdapter({
            db,
            auth,
            sdk: firestoreSdk,
            session: {
              uid: user.uid,
              email: user.email,
              storeId,
              role: "employee",
              emailVerified: user.emailVerified === true,
              membershipActive: false
            },
            now: options.now
          });
        }
        return createEmployeeAuthController({
          auth,
          authSdk,
          inviteContext: options.inviteContext || null,
          resolveStoreId,
          resolveMembership,
          createInvitationAdapter,
          onState: options.onState,
          onAuthorized: options.onAuthorized
        });
      }
      function createManagerInvitationAdapter2(options) {
        options = options || {};
        const { db, auth, firestoreSdk, session } = options;
        return createEmployeeInvitationFirestoreAdapter({
          db,
          auth,
          sdk: firestoreSdk,
          session,
          createId: options.createId,
          now: options.now
        });
      }
      module.exports = {
        createEmployeeFirebaseAuthController: createEmployeeFirebaseAuthController2,
        createManagerInvitationAdapter: createManagerInvitationAdapter2
      };
    }
  });

  // js/employee-kapp-remote-payload.js
  var require_employee_kapp_remote_payload = __commonJS({
    "js/employee-kapp-remote-payload.js"(exports, module) {
      "use strict";
      var ARRAY_COLLECTIONS = Object.freeze([
        "fabs",
        "cats",
        "whs",
        "whf",
        "inv",
        "invg",
        "stk",
        "stkg",
        "mov",
        "sal"
      ]);
      var REQUIRED_EMPLOYEE_COLLECTIONS = Object.freeze([
        "jobs",
        ...ARRAY_COLLECTIONS,
        "customerAccounts"
      ]);
      function assertRecordId(record, collection) {
        if (!record || typeof record !== "object" || Array.isArray(record) || record.id == null || !String(record.id).trim() || String(record.id).includes("/")) {
          throw new Error("EMPLOYEE_KAPP_RECORD_ID_INVALID:" + collection);
        }
        return String(record.id);
      }
      function keyed(records, collection) {
        if (!Array.isArray(records)) throw new Error("EMPLOYEE_KAPP_COLLECTION_REQUIRED:" + collection);
        const out = {};
        for (const record of records) {
          const id = assertRecordId(record, collection);
          if (Object.hasOwn(out, id)) throw new Error("EMPLOYEE_KAPP_DUPLICATE_ID:" + collection + ":" + id);
          out[id] = record;
        }
        return out;
      }
      function createEmployeeKappRemotePayload2(collections) {
        if (!collections || typeof collections !== "object" || Array.isArray(collections)) {
          throw new Error("EMPLOYEE_KAPP_COLLECTIONS_REQUIRED");
        }
        for (const name of REQUIRED_EMPLOYEE_COLLECTIONS) {
          if (!Object.hasOwn(collections, name)) throw new Error("EMPLOYEE_KAPP_COLLECTION_MISSING:" + name);
        }
        if (!collections.jobs || typeof collections.jobs !== "object" || Array.isArray(collections.jobs)) {
          throw new Error("EMPLOYEE_KAPP_JOBS_INVALID");
        }
        const jobs = {};
        for (const [id, record] of Object.entries(collections.jobs)) {
          if (!record || typeof record !== "object" || Array.isArray(record) || String(record.id == null ? id : record.id) !== id) {
            throw new Error("EMPLOYEE_KAPP_JOB_INVALID:" + id);
          }
          jobs[id] = record;
        }
        const payload = { jobs };
        for (const name of ARRAY_COLLECTIONS) payload[name] = keyed(collections[name], name);
        const accounts = keyed(collections.customerAccounts, "customerAccounts");
        for (const [id, account] of Object.entries(accounts)) {
          if (typeof account.customerKey !== "string" || typeof account.name !== "string") {
            throw new Error("EMPLOYEE_KAPP_CUSTOMER_IDENTITY_INVALID:" + id);
          }
          const identity = {
            id: account.id,
            type: "customerAccount",
            customerKey: account.customerKey,
            cust: account.name
          };
          if (account.phone != null) identity.phone = account.phone;
          if (Object.hasOwn(payload.sal, id)) throw new Error("EMPLOYEE_KAPP_CUSTOMER_ID_COLLISION:" + id);
          payload.sal[id] = identity;
        }
        payload.pur = {};
        payload.open = {};
        return Object.freeze(payload);
      }
      module.exports = {
        ARRAY_COLLECTIONS,
        REQUIRED_EMPLOYEE_COLLECTIONS,
        createEmployeeKappRemotePayload: createEmployeeKappRemotePayload2
      };
    }
  });

  // js/employee-kapp-snapshot-adapter.js
  var require_employee_kapp_snapshot_adapter = __commonJS({
    "js/employee-kapp-snapshot-adapter.js"(exports, module) {
      "use strict";
      var { createEmployeeKappRemotePayload: createEmployeeKappRemotePayload2 } = require_employee_kapp_remote_payload();
      function rowsByParent(groups, label) {
        if (!Array.isArray(groups)) throw new Error("EMPLOYEE_NESTED_GROUPS_REQUIRED:" + label);
        const out = /* @__PURE__ */ new Map();
        for (const group of groups) {
          if (!group || typeof group.parentId !== "string" || !Array.isArray(group.rows) || out.has(group.parentId)) throw new Error("EMPLOYEE_NESTED_GROUP_INVALID:" + label);
          const orderedRows = group.rows.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
          out.set(group.parentId, orderedRows.map((row) => {
            if (!row || typeof row.id !== "string" || !row.data || typeof row.data !== "object") {
              throw new Error("EMPLOYEE_NESTED_ROW_INVALID:" + label);
            }
            return { ...row.data, id: row.data.id == null ? row.id : row.data.id };
          }));
        }
        return out;
      }
      function records(rows, label) {
        if (!Array.isArray(rows)) throw new Error("EMPLOYEE_ROWS_REQUIRED:" + label);
        return rows.map((row) => {
          if (!row || typeof row.id !== "string" || !row.data || typeof row.data !== "object") {
            throw new Error("EMPLOYEE_ROW_INVALID:" + label);
          }
          return { ...row.data, id: row.data.id == null ? row.id : row.data.id };
        });
      }
      function createEmployeeKappSnapshot(collections) {
        if (!collections || typeof collections !== "object") {
          throw new Error("EMPLOYEE_COLLECTIONS_REQUIRED");
        }
        const lines = rowsByParent(collections.lines, "lines");
        const priceEdits = rowsByParent(collections.priceEdits, "priceEdits");
        const rolls = rowsByParent(collections.rolls, "rolls");
        const fabItems = rowsByParent(collections.fabItems, "fabItems");
        const sales = records(collections.sales, "sales").map((sale) => ({
          ...sale,
          lines: lines.get(sale.id) || [],
          priceEdits: priceEdits.get(sale.id) || []
        }));
        const inventory = records(collections.inventory, "inventory").map((material) => ({
          ...material,
          rolls: rolls.get(material.id) || []
        }));
        const fabs = records(collections.fabs, "fabs").map((fab) => ({
          ...fab,
          items: fabItems.get(fab.id) || []
        }));
        const jobs = {};
        if (Array.isArray(collections.jobs)) {
          for (const row of collections.jobs) {
            if (!row || typeof row.id !== "string" || !row.data || typeof row.data !== "object" || String(row.data.id) !== row.id || jobs[row.id]) {
              throw new Error("EMPLOYEE_JOB_ROW_INVALID");
            }
            jobs[row.id] = row.data;
          }
        } else if (collections.jobs && typeof collections.jobs === "object") {
          for (const [id, record] of Object.entries(collections.jobs)) {
            if (!record || typeof record !== "object" || String(record.id) !== id || jobs[id]) {
              throw new Error("EMPLOYEE_JOB_ROW_INVALID");
            }
            jobs[id] = record;
          }
        } else {
          throw new Error("EMPLOYEE_ROWS_REQUIRED:jobs");
        }
        return createEmployeeKappRemotePayload2({
          jobs,
          fabs,
          cats: records(collections.cats, "cats"),
          whs: records(collections.whs, "whs"),
          whf: records(collections.whf, "whf"),
          inv: records(collections.inv, "inv"),
          invg: records(collections.invg, "invg"),
          stk: inventory,
          stkg: records(collections.stkg, "stkg"),
          mov: records(collections.movements, "movements"),
          sal: sales,
          customerAccounts: records(collections.customerAccounts, "customerAccounts")
        });
      }
      module.exports = { createEmployeeKappSnapshot };
    }
  });

  // js/employee-operational-merge.js
  var require_employee_operational_merge = __commonJS({
    "js/employee-operational-merge.js"(exports, module) {
      "use strict";
      function indexById(rows, label) {
        if (!Array.isArray(rows)) throw new Error("MERGE_COLLECTION_REQUIRED:" + label);
        const out = /* @__PURE__ */ new Map();
        for (const row of rows) {
          if (!row || row.id == null) throw new Error("MERGE_ID_REQUIRED:" + label);
          const id = String(row.id);
          if (out.has(id)) {
            if (JSON.stringify(out.get(id)) === JSON.stringify(row)) continue;
            throw new Error("MERGE_DUPLICATE_ID_CONFLICT:" + label + ":" + id);
          }
          out.set(id, row);
        }
        return out;
      }
      function mergeRows(baseRows, updates, label) {
        const base = indexById(baseRows, label), incoming = indexById(updates, label);
        for (const [id, row] of incoming) {
          const old = base.get(id);
          base.set(id, old ? { ...old, ...row } : { ...row });
        }
        return Array.from(base.values());
      }
      function mergeSales(baseRows, updates) {
        const base = indexById(baseRows, "sales"), incoming = indexById(updates, "sales");
        for (const [id, update] of incoming) {
          const old = base.get(id);
          if (!old) {
            base.set(id, { ...update, lines: (update.lines || []).map((x) => ({ ...x })) });
            continue;
          }
          const oldLines = Array.isArray(old.lines) ? old.lines : [];
          const nextLines = (update.lines || []).map((line, index) => {
            const prior = oldLines[index];
            if (!prior) return { ...line };
            const sameMaterial = String(prior.mid || "") === String(line.mid || "") && String(prior.rid || "") === String(line.rid || "");
            return sameMaterial ? { ...prior, ...line, ...prior.c != null ? { c: prior.c } : {} } : { ...line };
          });
          const priceEdits = [...Array.isArray(old.priceEdits) ? old.priceEdits : []];
          for (const edit of update.priceEdits || []) {
            const key = String(edit.at) + "|" + String(edit.lineIndex) + "|" + String(edit.oldPrice) + "|" + String(edit.newPrice);
            if (!priceEdits.some((x) => String(x.at) + "|" + String(x.lineIndex) + "|" + String(x.oldPrice) + "|" + String(x.newPrice) === key)) priceEdits.push({ ...edit });
          }
          base.set(id, { ...old, ...update, paid: old.paid, lines: nextLines, priceEdits });
        }
        return Array.from(base.values());
      }
      function mergeInventory(baseRows, updates) {
        const base = indexById(baseRows, "inventory"), incoming = indexById(updates, "inventory");
        for (const [id, update] of incoming) {
          const old = base.get(id);
          if (!old) {
            base.set(id, { ...update, rolls: (update.rolls || []).map((x) => ({ ...x })) });
            continue;
          }
          const oldRolls = indexById(old.rolls || [], "rolls"), newRolls = indexById(update.rolls || [], "rolls");
          for (const [rid, roll] of newRolls) {
            const prior = oldRolls.get(rid);
            oldRolls.set(rid, prior ? { ...prior, ...roll, ...prior.buy != null ? { buy: prior.buy } : {} } : { ...roll });
          }
          base.set(id, { ...old, ...update, ...old.buy != null ? { buy: old.buy } : {}, rolls: Array.from(oldRolls.values()) });
        }
        return Array.from(base.values());
      }
      function mergeEmployeeOperationalDocuments(snapshot, documents) {
        if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) throw new Error("MERGE_KAPP_SNAPSHOT_REQUIRED");
        if (!Array.isArray(documents)) throw new Error("MERGE_DOCUMENTS_REQUIRED");
        const sales = /* @__PURE__ */ new Map(), inventory = /* @__PURE__ */ new Map(), movements = [];
        for (const item of documents) {
          if (!item || typeof item.path !== "string" || !item.data || typeof item.data !== "object") throw new Error("MERGE_DOCUMENT_INVALID");
          const match = item.path.match(/^stores\/[^/]+\/(sales\/[^/]+(?:\/lines\/[^/]+|\/priceEdits\/[^/]+)?|inventory\/[^/]+(?:\/rolls\/[^/]+)?|movements\/[^/]+)$/);
          if (!match) continue;
          const rel = match[1], parts = rel.split("/");
          if (parts[0] === "sales") {
            const id = parts[1], entry = sales.get(id) || { header: null, lines: /* @__PURE__ */ new Map(), priceEdits: [] };
            if (parts.length === 2) entry.header = item.data;
            else if (parts[2] === "lines") entry.lines.set(parts[3], item.data);
            else if (parts[2] === "priceEdits") entry.priceEdits.push(item.data);
            sales.set(id, entry);
          } else if (parts[0] === "inventory") {
            const id = parts[1], entry = inventory.get(id) || { header: null, rolls: /* @__PURE__ */ new Map() };
            if (parts.length === 2) entry.header = item.data;
            else entry.rolls.set(parts[3], item.data);
            inventory.set(id, entry);
          } else movements.push(item.data);
        }
        let saleUpdates = [];
        for (const [id, entry] of sales) {
          const existing = (snapshot.sal || []).find((x) => String(x.id) === id);
          if (!entry.header && !existing) continue;
          const lines = entry.lines.size ? Array.from(entry.lines.entries()).sort((a, b) => a[0].localeCompare(b[0])).map((x) => x[1]) : existing && Array.isArray(existing.lines) ? existing.lines : [];
          const history = [], seenHistory = /* @__PURE__ */ new Set();
          for (const edit of [...existing && Array.isArray(existing.priceEdits) ? existing.priceEdits : [], ...entry.priceEdits]) {
            const key = String(edit.at) + "|" + String(edit.lineIndex) + "|" + String(edit.oldPrice) + "|" + String(edit.newPrice);
            if (!seenHistory.has(key)) {
              seenHistory.add(key);
              history.push({ ...edit });
            }
          }
          saleUpdates.push({ ...existing, ...entry.header || {}, lines, priceEdits: history });
        }
        let inventoryUpdates = [];
        for (const [id, entry] of inventory) {
          const existing = (snapshot.stk || []).find((x) => String(x.id) === id);
          if (!entry.header && !existing) continue;
          const rolls = entry.rolls.size ? Array.from(entry.rolls.values()) : existing && existing.rolls || [];
          inventoryUpdates.push({ ...existing, ...entry.header || {}, rolls });
        }
        return Object.freeze({
          ...snapshot,
          sal: mergeSales(snapshot.sal || [], saleUpdates),
          stk: mergeInventory(snapshot.stk || [], inventoryUpdates),
          mov: mergeRows(snapshot.mov || [], movements, "movements")
        });
      }
      module.exports = { mergeEmployeeOperationalDocuments, mergeSales, mergeInventory };
    }
  });

  // js/employee-store-sync-coordinator.js
  var require_employee_store_sync_coordinator = __commonJS({
    "js/employee-store-sync-coordinator.js"(exports, module) {
      "use strict";
      var { createEmployeeKappSnapshot } = require_employee_kapp_snapshot_adapter();
      var { mergeEmployeeOperationalDocuments } = require_employee_operational_merge();
      function createEmployeeStoreSyncCoordinator(options) {
        options = options || {};
        const { session, publisher, reader, operationalReader, adaptSnapshot, buildPublicationPlan } = options;
        if (!session || !session.uid || !session.storeId || !["manager", "employee"].includes(session.role) || session.emailVerified !== true || session.membershipActive !== true) {
          throw new Error("STORE_SYNC_SESSION_INVALID");
        }
        if (session.role === "manager") {
          if (!publisher || typeof publisher.publish !== "function" || typeof adaptSnapshot !== "function" || typeof buildPublicationPlan !== "function") {
            throw new TypeError("manager publisher and snapshot adapters are required");
          }
          const managerApi = {
            role: "manager",
            publishSnapshot: async function(snapshot) {
              const adapted = adaptSnapshot(snapshot);
              const plan = buildPublicationPlan(adapted, session.storeId);
              if (!plan || plan.storeId !== session.storeId || plan.mode !== "employee-view-publication-plan" || plan.executed !== false) {
                throw new Error("STORE_SYNC_PUBLICATION_PLAN_INVALID");
              }
              return publisher.publish(plan);
            }
          };
          if (operationalReader && typeof operationalReader.listOperationalDocuments === "function") {
            managerApi.mergeOperationalDocuments = async function(snapshot) {
              if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
                throw new Error("MANAGER_KAPP_SNAPSHOT_REQUIRED");
              }
              const documents = await operationalReader.listOperationalDocuments();
              return mergeEmployeeOperationalDocuments(snapshot, documents);
            };
          }
          return Object.freeze(managerApi);
        }
        if (!reader || typeof reader.list !== "function" || typeof reader.get !== "function") {
          throw new TypeError("employee reader is required");
        }
        async function nested(kind, parents) {
          const out = [];
          for (const parent of parents) {
            const rows = await reader.list(kind, parent.id);
            out.push({ parentId: parent.id, rows });
          }
          return out;
        }
        return Object.freeze({
          role: "employee",
          loadEmployeeSnapshot: async function() {
            const [jobs, cats, whf, whs, invg, inv, stkg, fabs, sales, inventory, movements, customerAccounts] = await Promise.all([
              reader.list("jobs"),
              reader.list("cats"),
              reader.list("whf"),
              reader.list("whs"),
              reader.list("invg"),
              reader.list("inv"),
              reader.list("stkg"),
              reader.list("fabs"),
              reader.list("sales"),
              reader.list("inventory"),
              reader.list("movements"),
              reader.list("customerAccounts")
            ]);
            const [lines, priceEdits, rolls, fabItems] = await Promise.all([
              nested("lines", sales),
              nested("priceEdits", sales),
              nested("rolls", inventory),
              nested("fabItems", fabs)
            ]);
            const keyedJobs = Object.fromEntries(jobs.map((row) => [row.id, row.data]));
            const collections = Object.freeze({
              jobs: Object.freeze(keyedJobs),
              cats,
              whf,
              whs,
              invg,
              inv,
              stkg,
              fabs,
              sales,
              inventory,
              movements,
              customerAccounts,
              lines: Object.freeze(lines),
              priceEdits: Object.freeze(priceEdits),
              rolls: Object.freeze(rolls),
              fabItems: Object.freeze(fabItems)
            });
            const kappPayload = createEmployeeKappSnapshot(collections);
            return Object.freeze({
              mode: "employee-store-snapshot",
              storeId: session.storeId,
              collections,
              kappPayload
            });
          }
        });
      }
      module.exports = { createEmployeeStoreSyncCoordinator };
    }
  });

  // js/store-sync-contract.js
  var require_store_sync_contract = __commonJS({
    "js/store-sync-contract.js"(exports, module) {
      "use strict";
      var PUBLIC_COLLECTIONS = Object.freeze([
        "sales",
        "inventory",
        "movements",
        "customerAccounts",
        "customerLedger",
        "jobs"
      ]);
      var PRIVATE_COLLECTIONS = Object.freeze([
        "privateFinanceSales",
        "privateFinanceInventory",
        "purchases"
      ]);
      function createStoreSyncContract(session) {
        if (!session || typeof session !== "object") throw new Error("SESSION_REQUIRED");
        const { uid, storeId, role, membershipActive, emailVerified } = session;
        if (!uid || !storeId) throw new Error("IDENTITY_REQUIRED");
        if (role !== "manager" && role !== "employee") throw new Error("INVALID_ROLE");
        if (membershipActive !== true) throw new Error("MEMBERSHIP_INACTIVE");
        if (emailVerified !== true) throw new Error("EMAIL_NOT_VERIFIED");
        const scope = Object.freeze({ uid: String(uid), storeId: String(storeId), role });
        const root = `stores/${scope.storeId}`;
        function collectionPath(collection, access) {
          if (PUBLIC_COLLECTIONS.includes(collection) && access === "public") {
            return `${root}/${collection}`;
          }
          if (PRIVATE_COLLECTIONS.includes(collection) && access === "private") {
            if (scope.role !== "manager") throw new Error("PRIVATE_FINANCE_FORBIDDEN");
            return `${root}/${collection}`;
          }
          throw new Error("COLLECTION_ACCESS_DENIED");
        }
        function documentPath(collection, id, access) {
          if (typeof id !== "string" || !id.trim() || id.includes("/")) {
            throw new Error("INVALID_DOCUMENT_ID");
          }
          return `${collectionPath(collection, access)}/${id}`;
        }
        return Object.freeze({
          session: scope,
          publicCollectionPath: (name) => collectionPath(name, "public"),
          publicDocumentPath: (name, id) => documentPath(name, id, "public"),
          privateCollectionPath: (name) => collectionPath(name, "private"),
          privateDocumentPath: (name, id) => documentPath(name, id, "private")
        });
      }
      module.exports = {
        PUBLIC_COLLECTIONS,
        PRIVATE_COLLECTIONS,
        createStoreSyncContract
      };
    }
  });

  // js/employee-projection-guard.js
  var require_employee_projection_guard = __commonJS({
    "js/employee-projection-guard.js"(exports, module) {
      "use strict";
      var FORBIDDEN_KEYS = /* @__PURE__ */ new Set([
        "buy",
        "openingbalance",
        "openingbalances",
        "cost",
        "costs",
        "purchasecost",
        "purchasecosts",
        "purchaseprice",
        "purchaseprices",
        "suppliercost",
        "supplierprice",
        "profit",
        "profits",
        "grossprofit",
        "netprofit",
        "margin",
        "margins",
        "rollcost",
        "materialcost",
        "landedcost",
        "costsnapshot",
        "finance",
        "privatefinance"
      ]);
      function normalizedKey(key) {
        return String(key).toLowerCase().replace(/[^a-z0-9]/g, "");
      }
      function assertEmployeeSafe(value, path = "$", seen = /* @__PURE__ */ new Set(), supplierContext = false) {
        if (value === null || typeof value !== "object") return true;
        if (seen.has(value)) throw new Error("CYCLIC_PAYLOAD");
        seen.add(value);
        if (Array.isArray(value)) {
          value.forEach(
            (item, index) => assertEmployeeSafe(item, path + "[" + index + "]", seen, supplierContext)
          );
        } else {
          for (const [key, child] of Object.entries(value)) {
            const normalized = normalizedKey(key);
            const supplierFinancialAmount = supplierContext && ["amount", "total", "balance", "paid"].includes(normalized);
            if (FORBIDDEN_KEYS.has(normalized) || supplierFinancialAmount || /^(buy|purchase|supplier)(cost|price|amount)$/.test(normalized) || /^(profit|margin)(amount|value|total)?$/.test(normalized)) {
              throw new Error("EMPLOYEE_FINANCIAL_FIELD_FORBIDDEN:" + path + "." + key);
            }
            assertEmployeeSafe(
              child,
              path + "." + key,
              seen,
              supplierContext || normalized === "supplier"
            );
          }
        }
        seen.delete(value);
        return true;
      }
      function validateEmployeeProjection(projection) {
        if (!projection || typeof projection !== "object" || Array.isArray(projection)) {
          throw new Error("INVALID_PROJECTION");
        }
        assertEmployeeSafe(projection);
        return true;
      }
      module.exports = { validateEmployeeProjection };
    }
  });

  // js/employee-job-projection.js
  var require_employee_job_projection = __commonJS({
    "js/employee-job-projection.js"(exports, module) {
      "use strict";
      var HEAD_FIELDS = Object.freeze([
        "name",
        "phone",
        "addr",
        "date",
        "install"
      ]);
      var ROOM_FIELDS = Object.freeze(["name"]);
      var WINDOW_FIELDS = Object.freeze([
        "w",
        "h",
        "hb",
        "hd",
        "type",
        "lining",
        "velvet",
        "mount",
        "model",
        "full",
        "fabric",
        "note",
        "rt",
        "rollerProduct",
        "ctrl",
        "color",
        "meters",
        "dim",
        "item",
        "lm",
        "pc",
        "w2",
        "h2",
        "sd",
        "sd2",
        "pm",
        "ins",
        "lay",
        "chm",
        "vlm",
        "pcn",
        "rl1",
        "rp1",
        "rl2",
        "rp2",
        "rl3",
        "rp3",
        "w3",
        "h3",
        "sd3",
        "w4",
        "h4",
        "sd4",
        "w5",
        "h5",
        "sd5",
        "w6",
        "h6",
        "sd6",
        "w7",
        "h7",
        "sd7",
        "w8",
        "h8",
        "sd8",
        "w9",
        "h9",
        "sd9",
        "w10",
        "h10",
        "sd10"
      ]);
      function scalarCopy(source, fields, label) {
        const out = {};
        for (const key of fields) {
          if (!Object.hasOwn(source, key)) continue;
          const value = source[key];
          if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
            out[key] = value;
          } else {
            throw new Error("EMPLOYEE_JOB_INVALID_FIELD:" + label + ":" + key);
          }
        }
        return out;
      }
      function projectEmployeeJob(job) {
        if (!job || typeof job !== "object" || Array.isArray(job) || job.id == null || !String(job.id).trim() || String(job.id).includes("/")) {
          throw new Error("EMPLOYEE_JOB_ID_REQUIRED");
        }
        if (!job.head || typeof job.head !== "object" || Array.isArray(job.head) || !Array.isArray(job.rooms)) {
          throw new Error("EMPLOYEE_JOB_SHAPE_INVALID:" + job.id);
        }
        const head = scalarCopy(job.head, HEAD_FIELDS, "head");
        const rooms = job.rooms.map((room, roomIndex) => {
          if (!room || typeof room !== "object" || Array.isArray(room) || !Array.isArray(room.wins)) {
            throw new Error("EMPLOYEE_JOB_ROOM_INVALID:" + roomIndex);
          }
          const safeRoom = scalarCopy(room, ROOM_FIELDS, "room:" + roomIndex);
          safeRoom.wins = room.wins.map((win, winIndex) => {
            if (!win || typeof win !== "object" || Array.isArray(win)) {
              throw new Error("EMPLOYEE_JOB_WINDOW_INVALID:" + roomIndex + ":" + winIndex);
            }
            return scalarCopy(win, WINDOW_FIELDS, "window:" + roomIndex + ":" + winIndex);
          });
          return safeRoom;
        });
        return Object.freeze({
          id: String(job.id),
          head: Object.freeze(head),
          rooms: Object.freeze(rooms.map((room) => Object.freeze({
            ...room,
            wins: Object.freeze(room.wins.map((win) => Object.freeze(win)))
          }))),
          kind: typeof job.kind === "string" ? job.kind : "curtain",
          saved: job.saved === true,
          updated: Number.isFinite(Number(job.updated)) ? Number(job.updated) : 0
        });
      }
      function projectEmployeeJobs(records) {
        if (!records || typeof records !== "object" || Array.isArray(records)) {
          throw new Error("EMPLOYEE_JOBS_REQUIRED");
        }
        const out = {};
        for (const [id, job] of Object.entries(records)) {
          const safe = projectEmployeeJob({ ...job, id: job && job.id != null ? job.id : id });
          if (safe.id !== id) throw new Error("EMPLOYEE_JOB_KEY_ID_MISMATCH:" + id);
          out[id] = safe;
        }
        return Object.freeze(out);
      }
      module.exports = { HEAD_FIELDS, ROOM_FIELDS, WINDOW_FIELDS, projectEmployeeJob, projectEmployeeJobs };
    }
  });

  // js/employee-firestore-read-adapter.js
  var require_employee_firestore_read_adapter = __commonJS({
    "js/employee-firestore-read-adapter.js"(exports, module) {
      "use strict";
      var { createStoreSyncContract } = require_store_sync_contract();
      var { validateEmployeeProjection } = require_employee_projection_guard();
      var { projectEmployeeJob } = require_employee_job_projection();
      var SCHEMAS = {
        cats: { fields: ["id", "name", "cust"], required: ["id"], idField: "id" },
        whf: { fields: ["id", "name"], required: ["id", "name"], idField: "id" },
        whs: { fields: ["id", "fid", "name", "num", "m"], required: ["id", "fid"], idField: "id" },
        invg: { fields: ["id", "name"], required: ["id", "name"], idField: "id" },
        inv: { fields: ["id", "gid", "name", "m"], required: ["id", "gid"], idField: "id" },
        stkg: { fields: ["id", "name"], required: ["id", "name"], idField: "id" },
        fabs: { fields: ["id", "cust", "phone", "name", "num", "meters", "date"], required: ["id"], idField: "id" },
        fabItems: { fields: ["name", "num", "meters"], required: ["name", "num", "meters"] },
        jobs: { fields: ["id", "payload"], required: ["id", "payload"], idField: "id" },
        sales: { fields: ["id", "no", "ts", "d", "cust", "customerKey", "phone", "kind", "type", "currency", "disc", "note", "void", "rollerJobId"], required: ["id", "no", "ts"], idField: "id" },
        lines: { fields: ["mid", "rid", "name", "num", "roll", "external", "q", "p"], required: ["name", "q", "p"] },
        priceEdits: { fields: ["lineIndex", "item", "oldPrice", "newPrice", "at"], required: ["lineIndex", "oldPrice", "newPrice", "at"] },
        inventory: { fields: ["id", "gid", "name", "num", "warehouse", "open", "ws", "rt", "min", "external"], required: ["id", "name"], idField: "id" },
        rolls: { fields: ["id", "name", "open", "warehouse"], required: ["id", "name"], idField: "id" },
        movements: { fields: ["id", "mid", "rid", "t", "q", "ts", "d"], required: ["id", "mid", "t", "q"], idField: "id" },
        customerAccounts: { fields: ["id", "customerKey", "name", "phone"], required: ["id", "customerKey", "name"], idField: "id" }
      };
      function validateDocument(kind, id, data) {
        const schema = SCHEMAS[kind];
        if (!schema || !data || typeof data !== "object" || Array.isArray(data)) {
          throw new Error("EMPLOYEE_READ_DOCUMENT_INVALID");
        }
        if (kind === "jobs") {
          if (data.id !== id || typeof data.payload !== "string") {
            throw new Error("EMPLOYEE_JOB_DOCUMENT_INVALID");
          }
          let parsed;
          try {
            parsed = JSON.parse(data.payload);
          } catch (_) {
            throw new Error("EMPLOYEE_JOB_DOCUMENT_INVALID");
          }
          const job = projectEmployeeJob(parsed);
          if (job.id !== id || JSON.stringify(job) !== JSON.stringify(parsed)) {
            throw new Error("EMPLOYEE_JOB_DOCUMENT_INVALID");
          }
          return Object.freeze({ id, data: job });
        }
        validateEmployeeProjection(data);
        const keys = Object.keys(data);
        if (keys.some((key) => !schema.fields.includes(key) || !(data[key] === null || ["string", "number", "boolean"].includes(typeof data[key]))) || schema.required.some((key) => !Object.hasOwn(data, key) || data[key] == null)) {
          throw new Error("EMPLOYEE_READ_SCHEMA_INVALID");
        }
        if (schema.idField && String(data[schema.idField]) !== id) {
          throw new Error("EMPLOYEE_READ_DOCUMENT_ID_MISMATCH");
        }
        if (kind === "customerAccounts" && (typeof data.customerKey !== "string" || typeof data.name !== "string" || Object.hasOwn(data, "phone") && typeof data.phone !== "string")) {
          throw new Error("EMPLOYEE_CUSTOMER_IDENTITY_INVALID");
        }
        return Object.freeze({ id, data: Object.freeze({ ...data }) });
      }
      function createEmployeeFirestoreReadAdapter(options) {
        options = options || {};
        const { db, auth, sdk, session } = options;
        if (!db || !auth || !sdk) throw new TypeError("db, auth and sdk are required");
        for (const name of ["doc", "getDoc", "collection", "getDocs"]) {
          if (typeof sdk[name] !== "function") throw new TypeError("sdk." + name + " is required");
        }
        const contract = createStoreSyncContract(session);
        if (contract.session.role !== "employee") throw new Error("EMPLOYEE_READ_ADAPTER_ROLE_REQUIRED");
        function assertAuth() {
          const user = auth.currentUser;
          if (!user || user.uid !== contract.session.uid) throw new Error("AUTH_SESSION_MISMATCH");
          if (user.emailVerified !== true) throw new Error("AUTH_EMAIL_UNVERIFIED");
          if (String(user.email || "").toLowerCase() !== String(session.email || "").toLowerCase()) {
            throw new Error("AUTH_EMAIL_MISMATCH");
          }
          return user;
        }
        async function verifyMembership() {
          const user = assertAuth();
          const ref = sdk.doc(db, "stores", contract.session.storeId, "members", user.uid);
          const snap = await sdk.getDoc(ref);
          if (!snap || snap.exists() !== true) throw new Error("MEMBERSHIP_NOT_FOUND");
          const member = snap.data();
          if (!member || member.uid !== user.uid || String(member.email || "").toLowerCase() !== user.email.toLowerCase() || member.role !== "employee" || member.active !== true) {
            throw new Error("MEMBERSHIP_NOT_ACTIVE_EMPLOYEE");
          }
          assertAuth();
          return true;
        }
        async function list(kind, parentId) {
          if (!Object.hasOwn(SCHEMAS, kind)) throw new Error("EMPLOYEE_READ_COLLECTION_NOT_APPROVED");
          await verifyMembership();
          let ref;
          if (kind === "lines" || kind === "priceEdits" || kind === "rolls" || kind === "fabItems") {
            if (typeof parentId !== "string" || !parentId.trim() || parentId.includes("/")) {
              throw new Error("EMPLOYEE_READ_PARENT_ID_INVALID");
            }
            const parentView = kind === "rolls" ? "inventory" : kind === "fabItems" ? "fabs" : "sales";
            ref = sdk.collection(
              db,
              "stores",
              contract.session.storeId,
              "employeeViews",
              parentView,
              "items",
              parentId,
              kind === "fabItems" ? "items" : kind
            );
          } else {
            ref = sdk.collection(
              db,
              "stores",
              contract.session.storeId,
              "employeeViews",
              kind,
              "items"
            );
          }
          const result = await sdk.getDocs(ref);
          assertAuth();
          const rows = [];
          result.forEach((snap) => rows.push(validateDocument(kind, snap.id, snap.data())));
          return Object.freeze(rows);
        }
        async function get(kind, id, parentId) {
          if (!Object.hasOwn(SCHEMAS, kind)) throw new Error("EMPLOYEE_READ_COLLECTION_NOT_APPROVED");
          if (typeof id !== "string" || !id.trim() || id.includes("/")) {
            throw new Error("EMPLOYEE_READ_DOCUMENT_ID_INVALID");
          }
          await verifyMembership();
          let ref;
          if (kind === "lines" || kind === "priceEdits" || kind === "rolls" || kind === "fabItems") {
            if (typeof parentId !== "string" || !parentId.trim() || parentId.includes("/")) {
              throw new Error("EMPLOYEE_READ_PARENT_ID_INVALID");
            }
            const parentView = kind === "rolls" ? "inventory" : kind === "fabItems" ? "fabs" : "sales";
            ref = sdk.doc(
              db,
              "stores",
              contract.session.storeId,
              "employeeViews",
              parentView,
              "items",
              parentId,
              kind === "fabItems" ? "items" : kind,
              id
            );
          } else {
            ref = sdk.doc(
              db,
              "stores",
              contract.session.storeId,
              "employeeViews",
              kind,
              "items",
              id
            );
          }
          const snap = await sdk.getDoc(ref);
          assertAuth();
          if (!snap || snap.exists() !== true) return null;
          return validateDocument(kind, snap.id, snap.data());
        }
        return Object.freeze({ verifyMembership, list, get });
      }
      module.exports = { SCHEMAS, validateDocument, createEmployeeFirestoreReadAdapter };
    }
  });

  // js/employee-view-publisher.js
  var require_employee_view_publisher = __commonJS({
    "js/employee-view-publisher.js"(exports, module) {
      "use strict";
      var { validateDocument } = require_employee_firestore_read_adapter();
      var { projectEmployeeJob } = require_employee_job_projection();
      function validatePublicationPath(storeId, item) {
        if (!item || typeof item.path !== "string" || !item.data || typeof item.data !== "object" || Array.isArray(item.data)) {
          throw new Error("EMPLOYEE_VIEW_PUBLICATION_ENTRY_INVALID");
        }
        const prefix = "stores/" + storeId + "/employeeViews/";
        if (!item.path.startsWith(prefix)) throw new Error("EMPLOYEE_VIEW_PUBLICATION_SCOPE_INVALID");
        const parts = item.path.slice(prefix.length).split("/");
        if (parts.some((part) => !part)) throw new Error("EMPLOYEE_VIEW_PUBLICATION_PATH_NOT_APPROVED");
        if (parts[0] === "jobs" && parts[1] === "items" && parts.length === 3) {
          if (item.operation !== "set" || item.data.id !== parts[2] || typeof item.data.payload !== "string") {
            throw new Error("EMPLOYEE_JOB_PUBLICATION_INVALID");
          }
          let job;
          try {
            job = JSON.parse(item.data.payload);
          } catch (_) {
            throw new Error("EMPLOYEE_JOB_PUBLICATION_INVALID");
          }
          const safe = projectEmployeeJob(job);
          if (safe.id !== parts[2] || stableJson(safe) !== stableJson(job)) {
            throw new Error("EMPLOYEE_JOB_PUBLICATION_INVALID");
          }
          return;
        }
        if (parts[0] === "fabs" && parts[1] === "items" && parts[3] === "items" && parts.length === 5) {
          if (item.operation !== "set") throw new Error("EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID");
          validateDocument("fabItems", parts[4], item.data);
          return;
        }
        if (["cats", "whf", "whs", "invg", "inv", "stkg", "fabs"].includes(parts[0]) && parts[1] === "items" && parts.length === 3) {
          if (item.operation !== "set") throw new Error("EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID");
          validateDocument(parts[0], parts[2], item.data);
          return;
        }
        if (parts[0] === "sales" && parts[1] === "items" && parts.length === 3) {
          if (item.operation !== "set") throw new Error("EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID");
          validateDocument("sales", parts[2], item.data);
          return;
        }
        if (parts[0] === "sales" && parts[1] === "items" && parts[3] === "lines" && parts.length === 5) {
          if (item.operation !== "set") throw new Error("EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID");
          validateDocument("lines", parts[4], item.data);
          return;
        }
        if (parts[0] === "sales" && parts[1] === "items" && parts[3] === "priceEdits" && parts.length === 5) {
          if (item.operation !== "create") throw new Error("EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID");
          validateDocument("priceEdits", parts[4], item.data);
          return;
        }
        if (parts[0] === "inventory" && parts[1] === "items" && parts.length === 3) {
          if (item.operation !== "set") throw new Error("EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID");
          validateDocument("inventory", parts[2], item.data);
          return;
        }
        if (parts[0] === "inventory" && parts[1] === "items" && parts[3] === "rolls" && parts.length === 5) {
          if (item.operation !== "set") throw new Error("EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID");
          validateDocument("rolls", parts[4], item.data);
          return;
        }
        if (parts[0] === "movements" && parts[1] === "items" && parts.length === 3) {
          if (item.operation !== "set") throw new Error("EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID");
          validateDocument("movements", parts[2], item.data);
          return;
        }
        if (parts[0] === "customerAccounts" && parts[1] === "items" && parts.length === 3) {
          if (item.operation !== "set") throw new Error("EMPLOYEE_VIEW_PUBLICATION_OPERATION_INVALID");
          validateDocument("customerAccounts", parts[2], item.data);
          return;
        }
        throw new Error("EMPLOYEE_VIEW_PUBLICATION_PATH_NOT_APPROVED");
      }
      function stableJson(value) {
        if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
        if (value && typeof value === "object") {
          return "{" + Object.keys(value).sort().map(
            (key) => JSON.stringify(key) + ":" + stableJson(value[key])
          ).join(",") + "}";
        }
        return JSON.stringify(value);
      }
      function createEmployeeViewPublisher(options) {
        options = options || {};
        const { db, auth, sdk, session } = options;
        if (!db || !auth || !sdk) throw new TypeError("db, auth and sdk are required");
        for (const name of ["doc", "getDoc", "writeBatch"]) {
          if (typeof sdk[name] !== "function") throw new TypeError("sdk." + name + " is required");
        }
        if (!session || session.role !== "manager") throw new Error("EMPLOYEE_VIEW_PUBLISHER_MANAGER_REQUIRED");
        function assertAuth() {
          const user = auth.currentUser;
          if (!user || user.uid !== session.uid) throw new Error("AUTH_SESSION_MISMATCH");
          if (user.emailVerified !== true) throw new Error("AUTH_EMAIL_UNVERIFIED");
          if (String(user.email || "").toLowerCase() !== String(session.email || "").toLowerCase()) {
            throw new Error("AUTH_EMAIL_MISMATCH");
          }
          return user;
        }
        async function verifyMembership() {
          const user = assertAuth();
          if (session.legacyManager === true && session.storeId === user.uid) {
            assertAuth();
            return true;
          }
          const ref = sdk.doc(db, "stores", session.storeId, "members", user.uid);
          const snap = await sdk.getDoc(ref);
          if (!snap || snap.exists() !== true) throw new Error("MEMBERSHIP_NOT_FOUND");
          const member = snap.data();
          if (!member || member.uid !== user.uid || String(member.email || "").toLowerCase() !== user.email.toLowerCase() || member.role !== "manager" || member.active !== true) {
            throw new Error("MEMBERSHIP_NOT_ACTIVE_MANAGER");
          }
          assertAuth();
          return true;
        }
        async function publish(plan) {
          await verifyMembership();
          if (!plan || plan.mode !== "employee-view-publication-plan" || plan.executed !== false || plan.storeId !== session.storeId || !Array.isArray(plan.publications)) {
            throw new Error("EMPLOYEE_VIEW_PUBLICATION_PLAN_INVALID");
          }
          const seen = /* @__PURE__ */ new Set();
          for (const item of plan.publications) {
            validatePublicationPath(session.storeId, item);
            if (seen.has(item.path)) throw new Error("DUPLICATE_EMPLOYEE_VIEW_PUBLICATION_PATH");
            seen.add(item.path);
          }
          const pending = [];
          let skippedExistingCount = 0;
          for (const item of plan.publications) {
            const ref = sdk.doc(db, item.path);
            if (item.operation === "create") {
              const existing = await sdk.getDoc(ref);
              if (existing && existing.exists()) {
                if (stableJson(existing.data()) !== stableJson(item.data)) {
                  throw new Error("EMPLOYEE_VIEW_IMMUTABLE_DOCUMENT_CONFLICT");
                }
                skippedExistingCount++;
                continue;
              }
            }
            pending.push({ ref, data: item.data });
          }
          assertAuth();
          if (pending.length) {
            const batch = sdk.writeBatch(db);
            for (const item of pending) batch.set(item.ref, item.data);
            await batch.commit();
          }
          return Object.freeze({
            published: true,
            storeId: session.storeId,
            writeCount: pending.length,
            skippedExistingCount
          });
        }
        return Object.freeze({ verifyMembership, publish });
      }
      module.exports = { validatePublicationPath, createEmployeeViewPublisher };
    }
  });

  // js/manager-operational-read-adapter.js
  var require_manager_operational_read_adapter = __commonJS({
    "js/manager-operational-read-adapter.js"(exports, module) {
      "use strict";
      var ROOTS = Object.freeze(["sales", "inventory", "movements"]);
      var ALLOWED = Object.freeze({
        sales: /* @__PURE__ */ new Set(["id", "no", "ts", "d", "cust", "customerKey", "phone", "kind", "type", "currency", "disc", "note", "void", "rollerJobId"]),
        lines: /* @__PURE__ */ new Set(["mid", "rid", "name", "num", "roll", "external", "q", "p"]),
        priceEdits: /* @__PURE__ */ new Set(["lineIndex", "item", "oldPrice", "newPrice", "at"]),
        inventory: /* @__PURE__ */ new Set(["id", "gid", "name", "num", "warehouse", "open", "ws", "rt", "min", "external"]),
        rolls: /* @__PURE__ */ new Set(["id", "name", "open", "warehouse"]),
        movements: /* @__PURE__ */ new Set(["id", "mid", "rid", "t", "q", "ts", "d"])
      });
      function safeData(kind, id, data) {
        const allowed = ALLOWED[kind];
        if (!allowed || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("MANAGER_OPERATIONAL_DOCUMENT_INVALID");
        for (const [key, value] of Object.entries(data)) {
          if (!allowed.has(key) || !(value === null || ["string", "number", "boolean"].includes(typeof value))) throw new Error("MANAGER_OPERATIONAL_SCHEMA_INVALID:" + kind + ":" + key);
        }
        if (["sales", "inventory", "movements"].includes(kind) && String(data.id || "") !== id) throw new Error("MANAGER_OPERATIONAL_ID_MISMATCH:" + kind);
        return Object.freeze({ ...data });
      }
      function createManagerOperationalReadAdapter(options) {
        options = options || {};
        const { db, auth, sdk, session } = options;
        if (!session || session.role !== "manager" || !session.uid || session.storeId !== session.uid || session.emailVerified !== true || session.membershipActive !== true || typeof session.email !== "string") throw new Error("MANAGER_OPERATIONAL_SESSION_REQUIRED");
        if (!db || !auth || !sdk) throw new TypeError("db, auth and sdk are required");
        for (const name of ["doc", "getDoc", "collection", "getDocs"]) if (typeof sdk[name] !== "function") throw new TypeError("sdk." + name + " is required");
        function assertAuth() {
          const user = auth.currentUser;
          if (!user || user.uid !== session.uid) throw new Error("AUTH_SESSION_MISMATCH");
          if (user.emailVerified !== true || String(user.email || "").toLowerCase() !== session.email.toLowerCase()) throw new Error("AUTH_EMAIL_MISMATCH");
          return user;
        }
        async function verifyMembership() {
          const user = assertAuth();
          if (session.storeId === user.uid) {
            assertAuth();
            return true;
          }
          const ref = sdk.doc(db, "stores", session.storeId, "members", user.uid), snap = await sdk.getDoc(ref);
          if (!snap || snap.exists() !== true) throw new Error("MEMBERSHIP_NOT_FOUND");
          const member = snap.data();
          if (!member || member.uid !== user.uid || String(member.email || "").toLowerCase() !== user.email.toLowerCase() || member.role !== "manager" || member.active !== true) throw new Error("MEMBERSHIP_NOT_ACTIVE_MANAGER");
          assertAuth();
          return true;
        }
        async function listOperationalDocuments() {
          await verifyMembership();
          const docs = [];
          async function readRoot(kind) {
            const result = await sdk.getDocs(sdk.collection(db, "stores", session.storeId, kind));
            assertAuth();
            const parents = [];
            result.forEach((snap) => {
              const data = safeData(kind, snap.id, snap.data());
              docs.push({ path: "stores/" + session.storeId + "/" + kind + "/" + snap.id, data });
              parents.push(snap.id);
            });
            return parents;
          }
          async function readNested(parentKind, parentId, kind) {
            const result = await sdk.getDocs(sdk.collection(db, "stores", session.storeId, parentKind, parentId, kind));
            assertAuth();
            result.forEach((snap) => {
              const data = safeData(kind, snap.id, snap.data());
              docs.push({ path: "stores/" + session.storeId + "/" + parentKind + "/" + parentId + "/" + kind + "/" + snap.id, data });
            });
          }
          const [sales, inventory] = await Promise.all([readRoot("sales"), readRoot("inventory")]);
          await Promise.all([
            ...sales.map((id) => readNested("sales", id, "lines")),
            ...sales.map((id) => readNested("sales", id, "priceEdits")),
            ...inventory.map((id) => readNested("inventory", id, "rolls")),
            readRoot("movements")
          ]);
          await verifyMembership();
          return Object.freeze(docs.map((item) => Object.freeze({ path: item.path, data: item.data })));
        }
        return Object.freeze({ verifyMembership, listOperationalDocuments });
      }
      module.exports = { ROOTS, safeData, createManagerOperationalReadAdapter };
    }
  });

  // js/employee-sale-projection.js
  var require_employee_sale_projection = __commonJS({
    "js/employee-sale-projection.js"(exports, module) {
      "use strict";
      var HEADER_FIELDS = Object.freeze([
        "id",
        "no",
        "ts",
        "d",
        "cust",
        "customerKey",
        "phone",
        "kind",
        "type",
        "currency",
        "disc",
        "note",
        "void",
        "rollerJobId"
      ]);
      var LINE_FIELDS = Object.freeze([
        "mid",
        "rid",
        "name",
        "num",
        "roll",
        "external",
        "q",
        "p"
      ]);
      var PRICE_EDIT_FIELDS = Object.freeze([
        "lineIndex",
        "item",
        "oldPrice",
        "newPrice",
        "at"
      ]);
      function copyScalarFields(source, fields) {
        const output = {};
        for (const field of fields) {
          if (Object.prototype.hasOwnProperty.call(source, field)) {
            const value = source[field];
            if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
              output[field] = value;
            } else {
              throw new Error("INVALID_EMPLOYEE_SALE_FIELD:" + field);
            }
          }
        }
        return output;
      }
      function projectEmployeeSale(record) {
        if (!record || typeof record !== "object" || Array.isArray(record)) {
          throw new Error("INVALID_SALE_RECORD");
        }
        if (!Array.isArray(record.lines)) throw new Error("SALE_LINES_REQUIRED");
        const result = copyScalarFields(record, HEADER_FIELDS);
        result.lines = record.lines.map((line, index) => {
          if (!line || typeof line !== "object" || Array.isArray(line)) {
            throw new Error("INVALID_SALE_LINE:" + index);
          }
          return copyScalarFields(line, LINE_FIELDS);
        });
        if (Object.prototype.hasOwnProperty.call(record, "priceEdits")) {
          if (!Array.isArray(record.priceEdits)) throw new Error("INVALID_PRICE_EDIT_HISTORY");
          result.priceEdits = record.priceEdits.map((edit, index) => {
            if (!edit || typeof edit !== "object" || Array.isArray(edit)) {
              throw new Error("INVALID_PRICE_EDIT:" + index);
            }
            return copyScalarFields(edit, PRICE_EDIT_FIELDS);
          });
        }
        return result;
      }
      module.exports = {
        HEADER_FIELDS,
        LINE_FIELDS,
        PRICE_EDIT_FIELDS,
        projectEmployeeSale
      };
    }
  });

  // js/employee-inventory-projection.js
  var require_employee_inventory_projection = __commonJS({
    "js/employee-inventory-projection.js"(exports, module) {
      "use strict";
      var MATERIAL_FIELDS = Object.freeze([
        "id",
        "gid",
        "name",
        "num",
        "warehouse",
        "open",
        "ws",
        "rt",
        "min",
        "external"
      ]);
      var ROLL_FIELDS = Object.freeze(["id", "name", "open", "warehouse"]);
      function copyScalarFields(source, fields, label) {
        const output = {};
        for (const field of fields) {
          if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
          const value = source[field];
          if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
            output[field] = value;
          } else {
            throw new Error("INVALID_EMPLOYEE_INVENTORY_FIELD:" + label + ":" + field);
          }
        }
        return output;
      }
      function projectEmployeeInventory(records) {
        if (!Array.isArray(records)) throw new Error("INVENTORY_RECORDS_REQUIRED");
        return records.map((material, index) => {
          if (!material || typeof material !== "object" || Array.isArray(material)) {
            throw new Error("INVALID_EMPLOYEE_MATERIAL:" + index);
          }
          const result = copyScalarFields(material, MATERIAL_FIELDS, "material:" + index);
          if (result.id == null || String(result.id).trim() === "") {
            throw new Error("EMPLOYEE_MATERIAL_ID_REQUIRED:" + index);
          }
          if (Object.prototype.hasOwnProperty.call(material, "rolls")) {
            if (!Array.isArray(material.rolls)) {
              throw new Error("INVALID_EMPLOYEE_ROLLS:" + index);
            }
            result.rolls = material.rolls.map((roll, rollIndex) => {
              if (!roll || typeof roll !== "object" || Array.isArray(roll)) {
                throw new Error("INVALID_EMPLOYEE_ROLL:" + index + ":" + rollIndex);
              }
              const projected = copyScalarFields(roll, ROLL_FIELDS, "roll:" + index + ":" + rollIndex);
              if (projected.id == null || String(projected.id).trim() === "") {
                throw new Error("EMPLOYEE_ROLL_ID_REQUIRED:" + index + ":" + rollIndex);
              }
              return projected;
            });
          }
          return result;
        });
      }
      module.exports = { MATERIAL_FIELDS, ROLL_FIELDS, projectEmployeeInventory };
    }
  });

  // js/employee-movement-projection.js
  var require_employee_movement_projection = __commonJS({
    "js/employee-movement-projection.js"(exports, module) {
      "use strict";
      var MOVEMENT_FIELDS = Object.freeze(["id", "mid", "rid", "t", "q", "ts", "d"]);
      var MOVEMENT_TYPES = /* @__PURE__ */ new Set(["in", "out", "adj"]);
      function projectEmployeeMovements(records) {
        if (!Array.isArray(records)) throw new Error("MOVEMENTS_REQUIRED");
        return records.map((movement, index) => {
          if (!movement || typeof movement !== "object" || Array.isArray(movement)) {
            throw new Error("INVALID_EMPLOYEE_MOVEMENT:" + index);
          }
          const result = {};
          for (const field of MOVEMENT_FIELDS) {
            if (!Object.prototype.hasOwnProperty.call(movement, field)) continue;
            const value = movement[field];
            if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
              result[field] = value;
            } else {
              throw new Error("INVALID_EMPLOYEE_MOVEMENT_FIELD:" + field);
            }
          }
          if (result.id == null || String(result.id).trim() === "") {
            throw new Error("EMPLOYEE_MOVEMENT_ID_REQUIRED:" + index);
          }
          if (result.mid == null || String(result.mid).trim() === "") {
            throw new Error("EMPLOYEE_MOVEMENT_MATERIAL_REQUIRED:" + index);
          }
          if (!MOVEMENT_TYPES.has(result.t)) {
            throw new Error("INVALID_EMPLOYEE_MOVEMENT_TYPE:" + index);
          }
          if (result.q == null || !Number.isFinite(Number(result.q))) {
            throw new Error("INVALID_EMPLOYEE_MOVEMENT_QUANTITY:" + index);
          }
          return result;
        });
      }
      module.exports = { MOVEMENT_FIELDS, MOVEMENT_TYPES, projectEmployeeMovements };
    }
  });

  // js/employee-stock-group-projection.js
  var require_employee_stock_group_projection = __commonJS({
    "js/employee-stock-group-projection.js"(exports, module) {
      "use strict";
      function projectEmployeeStockGroups(records) {
        if (!Array.isArray(records)) throw new Error("STOCK_GROUPS_REQUIRED");
        const seen = /* @__PURE__ */ new Set();
        return records.map((group, index) => {
          if (!group || typeof group !== "object" || Array.isArray(group)) {
            throw new Error("INVALID_EMPLOYEE_STOCK_GROUP:" + index);
          }
          if (group.id == null || String(group.id).trim() === "") {
            throw new Error("EMPLOYEE_STOCK_GROUP_ID_REQUIRED:" + index);
          }
          if (typeof group.name !== "string" || !group.name.trim()) {
            throw new Error("EMPLOYEE_STOCK_GROUP_NAME_REQUIRED:" + index);
          }
          const id = String(group.id);
          if (seen.has(id)) throw new Error("DUPLICATE_EMPLOYEE_STOCK_GROUP_ID:" + id);
          seen.add(id);
          return { id: group.id, name: group.name };
        });
      }
      module.exports = { projectEmployeeStockGroups };
    }
  });

  // js/employee-customer-identity-projection.js
  var require_employee_customer_identity_projection = __commonJS({
    "js/employee-customer-identity-projection.js"(exports, module) {
      "use strict";
      function projectEmployeeCustomerIdentity(records) {
        if (!Array.isArray(records)) throw new Error("CUSTOMER_ACCOUNTS_REQUIRED");
        const seenIds = /* @__PURE__ */ new Set();
        const seenKeys = /* @__PURE__ */ new Set();
        return records.map((record, index) => {
          if (!record || typeof record !== "object" || Array.isArray(record)) {
            throw new Error("INVALID_EMPLOYEE_CUSTOMER_ACCOUNT:" + index);
          }
          if (record.id == null || String(record.id).trim() === "") {
            throw new Error("EMPLOYEE_CUSTOMER_ACCOUNT_ID_REQUIRED:" + index);
          }
          if (record.customerKey == null || !String(record.customerKey).trim()) {
            throw new Error("EMPLOYEE_CUSTOMER_KEY_REQUIRED:" + index);
          }
          if (typeof record.cust !== "string" || !record.cust.trim()) {
            throw new Error("EMPLOYEE_CUSTOMER_NAME_REQUIRED:" + index);
          }
          const id = String(record.id);
          const key = String(record.customerKey);
          if (seenIds.has(id)) throw new Error("DUPLICATE_EMPLOYEE_CUSTOMER_ACCOUNT_ID:" + id);
          if (seenKeys.has(key)) throw new Error("DUPLICATE_EMPLOYEE_CUSTOMER_KEY:" + key);
          seenIds.add(id);
          seenKeys.add(key);
          const output = { id: record.id, customerKey: record.customerKey, name: record.cust.trim() };
          if (record.phone != null && String(record.phone).trim()) output.phone = String(record.phone).trim();
          return output;
        });
      }
      module.exports = { projectEmployeeCustomerIdentity };
    }
  });

  // js/employee-catalog-projection.js
  var require_employee_catalog_projection = __commonJS({
    "js/employee-catalog-projection.js"(exports, module) {
      "use strict";
      var SCHEMAS = Object.freeze({
        cats: Object.freeze({ fields: ["id", "name", "cust"], required: ["id"] }),
        whf: Object.freeze({ fields: ["id", "name"], required: ["id", "name"] }),
        whs: Object.freeze({ fields: ["id", "fid", "name", "num", "m"], required: ["id", "fid"] }),
        invg: Object.freeze({ fields: ["id", "name"], required: ["id", "name"] }),
        inv: Object.freeze({ fields: ["id", "gid", "name", "m"], required: ["id", "gid"] })
      });
      function projectEmployeeCatalog(records, collection) {
        const schema = SCHEMAS[collection];
        if (!schema) throw new Error("EMPLOYEE_CATALOG_COLLECTION_NOT_APPROVED");
        if (!Array.isArray(records)) throw new Error("EMPLOYEE_CATALOG_RECORDS_REQUIRED:" + collection);
        const seen = /* @__PURE__ */ new Set();
        return records.map((record, index) => {
          if (!record || typeof record !== "object" || Array.isArray(record)) {
            throw new Error("EMPLOYEE_CATALOG_RECORD_INVALID:" + collection + ":" + index);
          }
          for (const key of Object.keys(record)) {
            if (!schema.fields.includes(key)) {
              throw new Error("EMPLOYEE_CATALOG_FIELD_NOT_ALLOWED:" + collection + ":" + key);
            }
          }
          const out = {};
          for (const key of schema.fields) {
            if (!Object.hasOwn(record, key)) continue;
            const value = record[key];
            if (value !== null && !["string", "number", "boolean"].includes(typeof value)) {
              throw new Error("EMPLOYEE_CATALOG_FIELD_NOT_SCALAR:" + collection + ":" + key);
            }
            out[key] = value;
          }
          for (const key of schema.required) {
            if (out[key] == null || String(out[key]).trim() === "") {
              throw new Error("EMPLOYEE_CATALOG_REQUIRED_FIELD_MISSING:" + collection + ":" + key);
            }
          }
          const id = String(out.id);
          if (id.includes("/") || seen.has(id)) {
            throw new Error("EMPLOYEE_CATALOG_ID_INVALID_OR_DUPLICATE:" + collection + ":" + id);
          }
          seen.add(id);
          return Object.freeze(out);
        });
      }
      function projectEmployeeCatalogs(collections) {
        if (!collections || typeof collections !== "object" || Array.isArray(collections)) {
          throw new Error("EMPLOYEE_CATALOG_COLLECTIONS_REQUIRED");
        }
        const out = {};
        for (const name of Object.keys(SCHEMAS)) out[name] = projectEmployeeCatalog(collections[name], name);
        return Object.freeze(out);
      }
      module.exports = { SCHEMAS, projectEmployeeCatalog, projectEmployeeCatalogs };
    }
  });

  // js/employee-fabs-projection.js
  var require_employee_fabs_projection = __commonJS({
    "js/employee-fabs-projection.js"(exports, module) {
      "use strict";
      var TOP_FIELDS = ["id", "cust", "phone", "items", "name", "num", "meters", "date"];
      var ITEM_FIELDS = ["name", "num", "meters"];
      function scalar(value, label) {
        if (value !== null && !["string", "number", "boolean"].includes(typeof value)) {
          throw new Error("EMPLOYEE_FAB_FIELD_INVALID:" + label);
        }
        return value;
      }
      function projectEmployeeFabs(records) {
        if (!Array.isArray(records)) throw new Error("EMPLOYEE_FABS_REQUIRED");
        const ids = /* @__PURE__ */ new Set();
        return records.map((record, index) => {
          if (!record || typeof record !== "object" || Array.isArray(record)) {
            throw new Error("EMPLOYEE_FAB_RECORD_INVALID:" + index);
          }
          const out = {};
          for (const key of TOP_FIELDS) {
            if (!Object.hasOwn(record, key)) continue;
            if (key === "items") {
              if (!Array.isArray(record.items)) throw new Error("EMPLOYEE_FAB_ITEMS_INVALID:" + index);
              out.items = record.items.map((item, itemIndex) => {
                if (!item || typeof item !== "object" || Array.isArray(item)) {
                  throw new Error("EMPLOYEE_FAB_ITEM_INVALID:" + index + ":" + itemIndex);
                }
                const projected = {};
                for (const field of ITEM_FIELDS) {
                  if (Object.hasOwn(item, field)) projected[field] = scalar(item[field], field);
                }
                return Object.freeze(projected);
              });
            } else out[key] = scalar(record[key], key);
          }
          if (out.id == null || String(out.id).trim() === "" || String(out.id).includes("/")) {
            throw new Error("EMPLOYEE_FAB_ID_INVALID:" + index);
          }
          if (ids.has(String(out.id))) throw new Error("EMPLOYEE_FAB_ID_DUPLICATE:" + out.id);
          ids.add(String(out.id));
          return Object.freeze(out);
        });
      }
      module.exports = { TOP_FIELDS, ITEM_FIELDS, projectEmployeeFabs };
    }
  });

  // js/legacy-snapshot-adapter.js
  var require_legacy_snapshot_adapter = __commonJS({
    "js/legacy-snapshot-adapter.js"(exports, module) {
      "use strict";
      var LEGACY_COLLECTIONS = Object.freeze([
        "jobs",
        "fabs",
        "cats",
        "whs",
        "whf",
        "inv",
        "invg",
        "stk",
        "stkg",
        "mov",
        "sal",
        "pur"
      ]);
      var ACCOUNT_TYPES = /* @__PURE__ */ new Set([
        "customerAccount",
        "customerOpeningBalance",
        "customerPayment",
        "customerAccountDeleted"
      ]);
      var { projectEmployeeSale } = require_employee_sale_projection();
      var { projectEmployeeInventory } = require_employee_inventory_projection();
      var { projectEmployeeMovements } = require_employee_movement_projection();
      var { projectEmployeeStockGroups } = require_employee_stock_group_projection();
      var { projectEmployeeCustomerIdentity } = require_employee_customer_identity_projection();
      var { projectEmployeeJobs } = require_employee_job_projection();
      var { projectEmployeeCatalogs } = require_employee_catalog_projection();
      var { projectEmployeeFabs } = require_employee_fabs_projection();
      function clone(value) {
        return JSON.parse(JSON.stringify(value));
      }
      function normalizeCustomerName(value) {
        return String(value == null ? "" : value).normalize("NFKC").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[\u200B-\u200F\uFEFF]/g, "").replace(/\s+/g, "").replace(/[أإآ]/g, "\u0627").replace(/ى/g, "\u064A").replace(/ة/g, "\u0647").replace(/[٠-٩۰-۹]/g, (d) => {
          const code = d.charCodeAt(0);
          return String(code >= 1776 ? code - 1776 : code - 1632);
        });
      }
      function numeric(value, code) {
        const n = Number(value);
        if (!Number.isFinite(n)) throw new Error(code);
        return n;
      }
      function normalizeLegacyCollection(value, name) {
        if (Array.isArray(value)) return clone(value);
        if (name === "jobs" && value && typeof value === "object") {
          return Object.entries(value).map(([key, record]) => {
            if (!record || typeof record !== "object" || Array.isArray(record)) {
              throw new Error("INVALID_JOB_RECORD:" + key);
            }
            const copy = clone(record);
            if (copy.id == null) copy.id = key;
            if (String(copy.id) !== String(key)) throw new Error("JOB_KEY_ID_MISMATCH:" + key);
            return copy;
          });
        }
        throw new Error("LEGACY_COLLECTION_REQUIRED:" + name);
      }
      function duplicateShape(record) {
        const value = record && typeof record === "object" ? record : {};
        const keys = Object.keys(value).sort().join(",");
        const rollIds = Array.isArray(value.rolls) ? value.rolls.map((roll) => roll && roll.id != null ? String(roll.id) : "?").join(",") : "none";
        return { keys, rollIds };
      }
      function countMaterialReferences(source, materialId) {
        const id = String(materialId);
        let movements = 0;
        let saleLines = 0;
        let purchaseLines = 0;
        for (const movement of source.mov || []) if (String(movement.mid) === id) movements++;
        for (const invoice of source.sal || []) {
          for (const line of Array.isArray(invoice.lines) ? invoice.lines : []) {
            if (String(line.mid) === id) saleLines++;
          }
        }
        for (const purchase of source.pur || []) {
          for (const line of Array.isArray(purchase.lines) ? purchase.lines : []) {
            if (String(line.mid) === id) purchaseLines++;
          }
        }
        return { movements, saleLines, purchaseLines };
      }
      function stableRecordJson(value) {
        if (Array.isArray(value)) return "[" + value.map(stableRecordJson).join(",") + "]";
        if (value && typeof value === "object") {
          return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableRecordJson(value[key])).join(",") + "}";
        }
        return JSON.stringify(value);
      }
      function collapseExactDuplicateStockRecords(records) {
        const firstById = /* @__PURE__ */ new Map();
        const unique = [];
        for (const record of records) {
          const id = record && record.id != null ? String(record.id) : null;
          if (id == null || !firstById.has(id)) {
            if (id != null) firstById.set(id, record);
            unique.push(record);
            continue;
          }
          if (stableRecordJson(firstById.get(id)) !== stableRecordJson(record)) unique.push(record);
        }
        return unique;
      }
      function assertUniqueIds(records, collection, source) {
        const firstIndexById = /* @__PURE__ */ new Map();
        for (let index = 0; index < records.length; index++) {
          const record = records[index];
          if (!record || record.id == null || String(record.id).trim() === "") {
            throw new Error("RECORD_ID_REQUIRED:" + collection + ":" + index);
          }
          const id = String(record.id);
          if (firstIndexById.has(id)) {
            const firstIndex = firstIndexById.get(id);
            const error = ["DUPLICATE_RECORD_ID", collection, id, firstIndex, index];
            if (collection === "stk" || collection === "stkg") {
              const first = records[firstIndex];
              const firstShape = duplicateShape(first);
              const nextShape = duplicateShape(record);
              const same = stableRecordJson(first) === stableRecordJson(record) ? "1" : "0";
              error.push("same=" + same);
              error.push("keys0=" + firstShape.keys);
              error.push("keys1=" + nextShape.keys);
              if (collection === "stk") {
                const refs = countMaterialReferences(source, id);
                error.push("rolls0=" + firstShape.rollIds);
                error.push("rolls1=" + nextShape.rollIds);
                error.push("refs=" + refs.movements + "," + refs.saleLines + "," + refs.purchaseLines);
              }
            }
            throw new Error(error.join(":"));
          }
          firstIndexById.set(id, index);
        }
      }
      function adaptLegacySnapshot(snapshot) {
        if (!snapshot || typeof snapshot !== "object") throw new Error("SNAPSHOT_REQUIRED");
        const source = {};
        for (const name of LEGACY_COLLECTIONS) {
          source[name] = normalizeLegacyCollection(snapshot[name], name);
        }
        source.stk = collapseExactDuplicateStockRecords(source.stk);
        source.stkg = collapseExactDuplicateStockRecords(source.stkg);
        for (const name of LEGACY_COLLECTIONS) {
          assertUniqueIds(source[name], name, source);
        }
        const materials = source.stk;
        const materialById = new Map(materials.map((m) => [String(m.id), m]));
        const rollByKey = /* @__PURE__ */ new Map();
        const rollCosts = [];
        const normalizedRolls = [];
        for (const material of materials) {
          if (material.external) continue;
          if (!Array.isArray(material.rolls)) throw new Error("MATERIAL_ROLLS_REQUIRED:" + material.id);
          const rollIds = /* @__PURE__ */ new Set();
          for (const roll of material.rolls) {
            if (!roll || roll.id == null || String(roll.id).trim() === "") {
              throw new Error("ROLL_ID_REQUIRED:" + material.id);
            }
            const rid = String(roll.id);
            if (rollIds.has(rid)) throw new Error("DUPLICATE_ROLL_ID:" + material.id + ":" + rid);
            rollIds.add(rid);
            const key = String(material.id) + "|" + rid;
            if (rollByKey.has(key)) throw new Error("DUPLICATE_ROLL_KEY:" + key);
            const warehouse = String(roll.warehouse || material.warehouse || "1");
            const openingMeters = numeric(roll.open == null ? 0 : roll.open, "INVALID_ROLL_OPENING:" + key);
            rollByKey.set(key, { materialId: String(material.id), rollId: rid, warehouse, openingMeters });
            normalizedRolls.push({ materialId: String(material.id), rollId: rid, warehouse, openingMeters, remainingMeters: openingMeters });
            if (roll.buy != null && roll.buy !== "") {
              rollCosts.push({ materialId: String(material.id), rollId: rid, warehouse, purchaseCostPerMeter: numeric(roll.buy, "INVALID_ROLL_COST:" + key) });
            } else if (material.buy != null && material.buy !== "") {
              rollCosts.push({ materialId: String(material.id), rollId: rid, warehouse, purchaseCostPerMeter: numeric(material.buy, "INVALID_MATERIAL_COST:" + material.id) });
            } else {
              throw new Error("ROLL_COST_MISSING:" + key);
            }
          }
        }
        const balanceByKey = new Map(normalizedRolls.map((r) => [r.materialId + "|" + r.rollId, r]));
        for (const movement of source.mov) {
          const key = String(movement.mid) + "|" + String(movement.rid || "");
          const roll = balanceByKey.get(key);
          if (!roll) throw new Error("MOVEMENT_ROLL_NOT_FOUND:" + (movement.id || key));
          const q = numeric(movement.q, "INVALID_MOVEMENT_QUANTITY:" + (movement.id || key));
          if (movement.t === "in") roll.remainingMeters += q;
          else if (movement.t === "out") roll.remainingMeters -= q;
          else if (movement.t === "adj") roll.remainingMeters += q;
          else throw new Error("UNKNOWN_MOVEMENT_TYPE:" + (movement.id || movement.t));
        }
        const employeeSales = [];
        const managerSaleFinance = [];
        const customerLedger = [];
        const accountControlRecords = [];
        const employeeCustomerAccounts = [];
        const activeCustomerKeys = /* @__PURE__ */ new Set();
        const pendingCustomerPayments = [];
        const deletedCustomerKeys = new Set(source.sal.filter((record) => record && !record.void && record.type === "customerAccountDeleted").map((record) => String(record.customerKey || normalizeCustomerName(record.cust || ""))).filter(Boolean));
        for (const record of source.sal) {
          if (ACCOUNT_TYPES.has(record.type)) {
            const customerName = String(record.cust || "").trim();
            const customerKey2 = String(record.customerKey || normalizeCustomerName(customerName));
            if (record.type === "customerAccount" && !record.void && customerName && customerKey2 && !deletedCustomerKeys.has(customerKey2)) {
              activeCustomerKeys.add(customerKey2);
              employeeCustomerAccounts.push(record);
            }
            if (record.type === "customerAccountDeleted" && !record.void) accountControlRecords.push(clone(record));
            if (record.type === "customerOpeningBalance" && !record.void && customerName && customerKey2 && !deletedCustomerKeys.has(customerKey2)) {
              activeCustomerKeys.add(customerKey2);
              customerLedger.push({
                id: String(record.id),
                customerId: customerKey2,
                currency: String(record.currency || "USD"),
                kind: "opening",
                amount: numeric(record.amount, "INVALID_CUSTOMER_LEDGER_AMOUNT:" + record.id),
                void: false
              });
            }
            if (record.type === "customerPayment" && !record.void && customerName && customerKey2 && !deletedCustomerKeys.has(customerKey2)) {
              pendingCustomerPayments.push({
                id: String(record.id),
                customerId: customerKey2,
                currency: String(record.currency || "USD"),
                amount: numeric(record.amount, "INVALID_CUSTOMER_LEDGER_AMOUNT:" + record.id)
              });
            }
            continue;
          }
          if (!Array.isArray(record.lines)) {
            throw new Error("UNCLASSIFIED_SAL_RECORD:" + record.id);
          }
          const linesForFinance = [];
          for (let index = 0; index < record.lines.length; index++) {
            const line = record.lines[index];
            const q = numeric(line.q, "INVALID_SALE_QUANTITY:" + record.id + ":" + index);
            const p = numeric(line.p, "INVALID_SALE_PRICE:" + record.id + ":" + index);
            const external = !!(line.external || (materialById.get(String(line.mid)) || {}).external);
            const c = external && (line.c == null || line.c === "") ? null : numeric(line.c, "INVALID_HISTORICAL_LINE_COST:" + record.id + ":" + index);
            linesForFinance.push({
              lineIndex: index,
              mid: String(line.mid || ""),
              rid: String(line.rid || ""),
              q,
              p,
              c,
              external
            });
            if (!record.void && !line.external && materialById.has(String(line.mid))) {
              const key = String(line.mid) + "|" + String(line.rid || "");
              const roll = balanceByKey.get(key);
              if (!roll) throw new Error("SALE_ROLL_NOT_FOUND:" + record.id + ":" + index);
              roll.remainingMeters -= q;
            }
          }
          const discount = numeric(record.disc == null || record.disc === "" ? 0 : record.disc, "INVALID_SALE_DISCOUNT:" + record.id);
          const customerKey = String(record.customerKey || normalizeCustomerName(record.cust || ""));
          if (!record.void && String(record.cust || "").trim() && customerKey && !deletedCustomerKeys.has(customerKey)) {
            activeCustomerKeys.add(customerKey);
            const gross = linesForFinance.reduce((sum, line) => sum + line.q * line.p, 0);
            const net = Math.round((gross - discount + Number.EPSILON) * 100) / 100;
            const paid = numeric(record.paid == null || record.paid === "" ? 0 : record.paid, "INVALID_CUSTOMER_INVOICE_PAID:" + record.id);
            customerLedger.push({ id: String(record.id) + ":charge", customerId: customerKey, currency: "USD", kind: "charge", amount: net, void: false });
            if (paid > 0) customerLedger.push({ id: String(record.id) + ":invoice-paid", customerId: customerKey, currency: "USD", kind: "payment", amount: paid, void: false });
          }
          employeeSales.push(projectEmployeeSale(record));
          managerSaleFinance.push({
            id: String(record.id),
            invoiceId: String(record.id),
            void: !!record.void,
            currency: String(record.currency || "USD"),
            discount,
            lines: linesForFinance
          });
        }
        for (const payment of pendingCustomerPayments) {
          if (activeCustomerKeys.has(payment.customerId)) {
            customerLedger.push({ ...payment, kind: "payment", void: false });
          }
        }
        const privateMaterialCosts = materials.filter((m) => !m.external && m.buy != null && m.buy !== "").map((m) => ({ materialId: String(m.id), defaultPurchaseCostPerMeter: numeric(m.buy, "INVALID_MATERIAL_COST:" + m.id) }));
        const publicCollections = {};
        publicCollections.jobs = projectEmployeeJobs(Object.fromEntries(source.jobs.map((job) => [String(job.id), job])));
        publicCollections.fabs = projectEmployeeFabs(source.fabs);
        Object.assign(publicCollections, projectEmployeeCatalogs({
          cats: source.cats,
          whs: source.whs,
          whf: source.whf,
          inv: source.inv,
          invg: source.invg
        }));
        publicCollections.stkg = projectEmployeeStockGroups(source.stkg);
        publicCollections.mov = projectEmployeeMovements(source.mov);
        publicCollections.stk = projectEmployeeInventory(source.stk);
        publicCollections.sal = employeeSales;
        publicCollections.customerAccounts = projectEmployeeCustomerIdentity(employeeCustomerAccounts);
        return Object.freeze({
          mode: "legacy-kapp-snapshot-adapter",
          readOnly: true,
          writesPerformed: 0,
          sourceManifest: Object.freeze(Object.fromEntries(LEGACY_COLLECTIONS.map((name) => [
            name,
            Object.freeze({ count: source[name].length, ids: Object.freeze(source[name].map((x) => String(x.id)).sort()) })
          ]))),
          employee: Object.freeze({ collections: Object.freeze(publicCollections) }),
          managerFinance: Object.freeze({
            saleCosts: Object.freeze(managerSaleFinance),
            customerLedger: Object.freeze(customerLedger),
            accountControlRecords: Object.freeze(accountControlRecords),
            legacySal: Object.freeze(source.sal),
            legacyInventoryRecords: Object.freeze(source.stk),
            purchases: Object.freeze(source.pur),
            rollCosts: Object.freeze(rollCosts),
            materialCosts: Object.freeze(privateMaterialCosts),
            inventory: Object.freeze(normalizedRolls.map((r) => Object.freeze({ ...r, remainingMeters: Math.round((r.remainingMeters + Number.EPSILON) * 1e4) / 1e4 })))
          })
        });
      }
      module.exports = { LEGACY_COLLECTIONS, adaptLegacySnapshot };
    }
  });

  // js/employee-store-document-adapter.js
  var require_employee_store_document_adapter = __commonJS({
    "js/employee-store-document-adapter.js"(exports, module) {
      "use strict";
      var HEADER_FIELDS = /* @__PURE__ */ new Set([
        "id",
        "no",
        "ts",
        "d",
        "cust",
        "customerKey",
        "phone",
        "kind",
        "type",
        "currency",
        "disc",
        "note",
        "void",
        "rollerJobId"
      ]);
      var LINE_FIELDS = /* @__PURE__ */ new Set([
        "mid",
        "rid",
        "name",
        "num",
        "roll",
        "external",
        "q",
        "p"
      ]);
      var PRICE_EDIT_FIELDS = /* @__PURE__ */ new Set(["lineIndex", "item", "oldPrice", "newPrice", "at"]);
      var MATERIAL_FIELDS = /* @__PURE__ */ new Set([
        "id",
        "gid",
        "name",
        "num",
        "warehouse",
        "open",
        "ws",
        "rt",
        "min",
        "external"
      ]);
      var ROLL_FIELDS = /* @__PURE__ */ new Set(["id", "name", "open", "warehouse"]);
      var MOVEMENT_FIELDS = /* @__PURE__ */ new Set(["id", "mid", "rid", "t", "q", "ts", "d"]);
      var CUSTOMER_FIELDS = /* @__PURE__ */ new Set(["id", "customerKey", "name", "phone"]);
      var { projectEmployeeJobs } = require_employee_job_projection();
      var { projectEmployeeCatalogs } = require_employee_catalog_projection();
      var { projectEmployeeFabs } = require_employee_fabs_projection();
      var { projectEmployeeStockGroups } = require_employee_stock_group_projection();
      function assertId(value, code) {
        if (value == null || !String(value).trim() || String(value).includes("/")) {
          throw new Error(code);
        }
        return String(value);
      }
      function scalar(value) {
        return value === null || ["string", "number", "boolean"].includes(typeof value);
      }
      function exactScalarDocument(source, allowed, required, code) {
        if (!source || typeof source !== "object" || Array.isArray(source)) {
          throw new Error(code + ":OBJECT_REQUIRED");
        }
        for (const key of Object.keys(source)) {
          if (!allowed.has(key)) throw new Error(code + ":UNKNOWN_FIELD:" + key);
          if (!scalar(source[key])) throw new Error(code + ":NON_SCALAR_FIELD:" + key);
        }
        for (const key of required) {
          if (!Object.prototype.hasOwnProperty.call(source, key) || source[key] == null) {
            throw new Error(code + ":REQUIRED_FIELD:" + key);
          }
        }
        return Object.fromEntries(Object.entries(source));
      }
      function requireArray(value, code) {
        if (!Array.isArray(value)) throw new Error(code);
        return value;
      }
      function buildEmployeeStoreDocuments(adaptedSnapshot, storeId) {
        const store = assertId(storeId, "STORE_ID_REQUIRED");
        const collections = adaptedSnapshot && adaptedSnapshot.employee && adaptedSnapshot.employee.collections;
        if (!collections || typeof collections !== "object") {
          throw new Error("EMPLOYEE_PROJECTION_REQUIRED");
        }
        const documents = [];
        const add = (path, data) => documents.push(Object.freeze({
          path: "stores/" + store + "/" + path,
          data: Object.freeze(data)
        }));
        if (collections.jobs !== void 0) {
          const jobs = projectEmployeeJobs(collections.jobs);
          for (const [jobId, job] of Object.entries(jobs)) {
            add("jobs/" + assertId(jobId, "JOB_ID_REQUIRED"), {
              id: jobId,
              payload: JSON.stringify(job)
            });
          }
        }
        const catalogs = projectEmployeeCatalogs({
          cats: requireArray(collections.cats, "EMPLOYEE_CATS_REQUIRED"),
          whf: requireArray(collections.whf, "EMPLOYEE_WHF_REQUIRED"),
          whs: requireArray(collections.whs, "EMPLOYEE_WHS_REQUIRED"),
          invg: requireArray(collections.invg, "EMPLOYEE_INVG_REQUIRED"),
          inv: requireArray(collections.inv, "EMPLOYEE_INV_REQUIRED")
        });
        for (const fab of projectEmployeeFabs(requireArray(collections.fabs, "EMPLOYEE_FABS_REQUIRED"))) {
          const id = assertId(fab.id, "EMPLOYEE_FAB_ID_REQUIRED");
          const { items, ...header } = fab;
          const data = { ...header, id };
          for (const field of ["cust", "phone", "name", "num", "meters", "date"]) {
            if (Object.hasOwn(fab, field)) data[field] = fab[field];
          }
          add("fabs/" + id, data);
          (items || []).forEach((item, index) => {
            add("fabs/" + id + "/items/item-" + String(index).padStart(6, "0"), item);
          });
        }
        for (const group of projectEmployeeStockGroups(requireArray(collections.stkg, "EMPLOYEE_STKG_REQUIRED"))) {
          const id = assertId(group.id, "EMPLOYEE_STOCK_GROUP_ID_REQUIRED");
          add("stkg/" + id, { id, name: group.name });
        }
        for (const name of ["cats", "whf", "whs", "invg", "inv"]) {
          for (const record of catalogs[name]) {
            const id = assertId(record.id, "EMPLOYEE_CATALOG_ID_REQUIRED:" + name);
            add(name + "/" + id, record);
          }
        }
        for (const sale of requireArray(collections.sal, "EMPLOYEE_SALES_REQUIRED")) {
          const saleId = assertId(sale && sale.id, "SALE_ID_REQUIRED");
          const { lines, priceEdits, ...headerSource } = sale;
          const header = exactScalarDocument(
            headerSource,
            HEADER_FIELDS,
            ["id", "no", "ts"],
            "SALE_HEADER"
          );
          if (String(header.id) !== saleId) throw new Error("SALE_ID_MISMATCH");
          add("sales/" + saleId, header);
          for (const [index, line] of requireArray(lines, "SALE_LINES_REQUIRED").entries()) {
            const lineData = exactScalarDocument(
              line,
              LINE_FIELDS,
              ["name", "q", "p"],
              "SALE_LINE"
            );
            add("sales/" + saleId + "/lines/line-" + String(index).padStart(6, "0"), lineData);
          }
          if (priceEdits !== void 0) {
            for (const [index, edit] of requireArray(priceEdits, "PRICE_EDITS_REQUIRED").entries()) {
              const editData = exactScalarDocument(
                edit,
                PRICE_EDIT_FIELDS,
                ["lineIndex", "oldPrice", "newPrice", "at"],
                "PRICE_EDIT"
              );
              add("sales/" + saleId + "/priceEdits/edit-" + String(index).padStart(6, "0"), editData);
            }
          }
        }
        for (const material of requireArray(collections.stk, "EMPLOYEE_INVENTORY_REQUIRED")) {
          const materialId = assertId(material && material.id, "MATERIAL_ID_REQUIRED");
          const { rolls, ...materialSource } = material;
          const materialData = exactScalarDocument(
            materialSource,
            MATERIAL_FIELDS,
            ["id", "name"],
            "INVENTORY_MATERIAL"
          );
          if (String(materialData.id) !== materialId) throw new Error("MATERIAL_ID_MISMATCH");
          add("inventory/" + materialId, materialData);
          if (rolls !== void 0) {
            for (const [index, roll] of requireArray(rolls, "INVENTORY_ROLLS_REQUIRED").entries()) {
              const rollId = assertId(roll && roll.id, "ROLL_ID_REQUIRED");
              const rollData = exactScalarDocument(
                roll,
                ROLL_FIELDS,
                ["id", "name"],
                "INVENTORY_ROLL"
              );
              if (String(rollData.id) !== rollId) throw new Error("ROLL_ID_MISMATCH");
              add("inventory/" + materialId + "/rolls/" + rollId, rollData);
            }
          }
        }
        for (const movement of requireArray(collections.mov, "EMPLOYEE_MOVEMENTS_REQUIRED")) {
          const movementId = assertId(movement && movement.id, "MOVEMENT_ID_REQUIRED");
          const movementData = exactScalarDocument(
            movement,
            MOVEMENT_FIELDS,
            ["id", "mid", "t", "q"],
            "MOVEMENT"
          );
          if (String(movementData.id) !== movementId) throw new Error("MOVEMENT_ID_MISMATCH");
          if (!["in", "out", "adj"].includes(movementData.t)) {
            throw new Error("MOVEMENT_TYPE_INVALID");
          }
          if (!Number.isFinite(Number(movementData.q))) throw new Error("MOVEMENT_QUANTITY_INVALID");
          add("movements/" + movementId, movementData);
        }
        for (const customer of requireArray(collections.customerAccounts, "EMPLOYEE_CUSTOMERS_REQUIRED")) {
          const customerId = assertId(customer && customer.id, "CUSTOMER_ID_REQUIRED");
          const customerData = exactScalarDocument(
            customer,
            CUSTOMER_FIELDS,
            ["id", "customerKey", "name"],
            "CUSTOMER_IDENTITY"
          );
          if (String(customerData.id) !== customerId) throw new Error("CUSTOMER_ID_MISMATCH");
          add("customerAccounts/" + customerId, customerData);
        }
        const paths = /* @__PURE__ */ new Set();
        for (const document of documents) {
          if (paths.has(document.path)) throw new Error("DUPLICATE_EMPLOYEE_DOCUMENT_PATH:" + document.path);
          paths.add(document.path);
        }
        return Object.freeze({
          mode: "employee-store-document-projection",
          storeId: store,
          readOnly: true,
          writesPerformed: 0,
          documents: Object.freeze(documents)
        });
      }
      module.exports = { buildEmployeeStoreDocuments };
    }
  });

  // js/employee-view-publication-plan.js
  var require_employee_view_publication_plan = __commonJS({
    "js/employee-view-publication-plan.js"(exports, module) {
      "use strict";
      var { buildEmployeeStoreDocuments } = require_employee_store_document_adapter();
      var { validateEmployeeProjection } = require_employee_projection_guard();
      function mapEmployeeViewPath(sourcePath) {
        let m;
        if (m = sourcePath.match(/^stores\/[^/]+\/(cats|whf|whs|invg|inv|stkg|fabs)\/([^/]+)$/)) return m[1] + "/items/" + m[2];
        if (m = sourcePath.match(/^stores\/[^/]+\/jobs\/([^/]+)$/)) return "jobs/items/" + m[1];
        if (m = sourcePath.match(/^stores\/[^/]+\/sales\/([^/]+)$/)) return "sales/items/" + m[1];
        if (m = sourcePath.match(/^stores\/[^/]+\/sales\/([^/]+)\/lines\/([^/]+)$/)) return "sales/items/" + m[1] + "/lines/" + m[2];
        if (m = sourcePath.match(/^stores\/[^/]+\/sales\/([^/]+)\/priceEdits\/([^/]+)$/)) return "sales/items/" + m[1] + "/priceEdits/" + m[2];
        if (m = sourcePath.match(/^stores\/[^/]+\/inventory\/([^/]+)$/)) return "inventory/items/" + m[1];
        if (m = sourcePath.match(/^stores\/[^/]+\/inventory\/([^/]+)\/rolls\/([^/]+)$/)) return "inventory/items/" + m[1] + "/rolls/" + m[2];
        if (m = sourcePath.match(/^stores\/[^/]+\/movements\/([^/]+)$/)) return "movements/items/" + m[1];
        if (m = sourcePath.match(/^stores\/[^/]+\/customerAccounts\/([^/]+)$/)) return "customerAccounts/items/" + m[1];
        throw new Error("EMPLOYEE_VIEW_SOURCE_PATH_NOT_APPROVED");
      }
      function createEmployeeViewPublicationPlan(adaptedSnapshot, storeId) {
        const built = buildEmployeeStoreDocuments(adaptedSnapshot, storeId);
        const prefix = "stores/" + built.storeId + "/employeeViews/";
        const seen = /* @__PURE__ */ new Set();
        const publications = built.documents.map((document) => {
          const relative = mapEmployeeViewPath(document.path);
          const path = prefix + relative;
          if (seen.has(path)) throw new Error("DUPLICATE_EMPLOYEE_VIEW_PATH");
          seen.add(path);
          validateEmployeeProjection(document.data);
          return Object.freeze({
            operation: relative.includes("/priceEdits/") ? "create" : "set",
            path,
            data: Object.freeze({ ...document.data })
          });
        });
        return Object.freeze({
          mode: "employee-view-publication-plan",
          storeId: built.storeId,
          executed: false,
          writeCount: publications.length,
          publications: Object.freeze(publications)
        });
      }
      module.exports = { mapEmployeeViewPath, createEmployeeViewPublicationPlan };
    }
  });

  // js/employee-store-sync-factory.js
  var require_employee_store_sync_factory = __commonJS({
    "js/employee-store-sync-factory.js"(exports, module) {
      "use strict";
      var { createEmployeeStoreSyncCoordinator } = require_employee_store_sync_coordinator();
      var { createEmployeeViewPublisher } = require_employee_view_publisher();
      var { createEmployeeFirestoreReadAdapter } = require_employee_firestore_read_adapter();
      var { createManagerOperationalReadAdapter } = require_manager_operational_read_adapter();
      var { adaptLegacySnapshot } = require_legacy_snapshot_adapter();
      var { createEmployeeViewPublicationPlan } = require_employee_view_publication_plan();
      function createEmployeeStoreSync2(options) {
        options = options || {};
        const { session, db, auth, sdk } = options;
        if (!session || typeof session.email !== "string" || !session.email.trim()) {
          throw new Error("VERIFIED_SESSION_EMAIL_REQUIRED");
        }
        if (!db || !auth || !sdk) throw new TypeError("db, auth and sdk are required");
        if (session.role === "manager") {
          const publisher = createEmployeeViewPublisher({ db, auth, sdk, session });
          const operationalReader = createManagerOperationalReadAdapter({ db, auth, sdk, session });
          return createEmployeeStoreSyncCoordinator({
            session,
            publisher,
            operationalReader,
            adaptSnapshot: options.adaptSnapshot || adaptLegacySnapshot,
            buildPublicationPlan: options.buildPublicationPlan || createEmployeeViewPublicationPlan
          });
        }
        if (session.role === "employee") {
          const reader = createEmployeeFirestoreReadAdapter({ db, auth, sdk, session });
          return createEmployeeStoreSyncCoordinator({ session, reader });
        }
        throw new Error("STORE_SYNC_ROLE_INVALID");
      }
      module.exports = { createEmployeeStoreSync: createEmployeeStoreSync2 };
    }
  });

  // js/employee-kapp-runtime-adapter.js
  var require_employee_kapp_runtime_adapter = __commonJS({
    "js/employee-kapp-runtime-adapter.js"(exports, module) {
      "use strict";
      var REQUIRED_MAPS = Object.freeze([
        "jobs",
        "fabs",
        "cats",
        "whs",
        "whf",
        "inv",
        "invg",
        "stk",
        "stkg",
        "mov",
        "sal",
        "pur"
      ]);
      function validateEmployeePayload(payload) {
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
          throw new Error("EMPLOYEE_KAPP_PAYLOAD_REQUIRED");
        }
        for (const key of REQUIRED_MAPS) {
          if (!Object.hasOwn(payload, key) || !payload[key] || typeof payload[key] !== "object" || Array.isArray(payload[key])) {
            throw new Error("EMPLOYEE_KAPP_PAYLOAD_MAP_INVALID:" + key);
          }
        }
        if (Object.keys(payload.pur).length !== 0 || payload.open && typeof payload.open === "object" && Object.keys(payload.open).length !== 0) {
          throw new Error("EMPLOYEE_PRIVATE_FINANCE_MUST_BE_EMPTY");
        }
        return true;
      }
      function buildManagerKappRemotePatch(snapshot) {
        if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
          throw new Error("MANAGER_KAPP_SNAPSHOT_REQUIRED");
        }
        const patch = {};
        for (const key of REQUIRED_MAPS) patch[key] = {};
        for (const [sourceKey, targetKey] of [["sal", "sal"], ["stk", "stk"], ["mov", "mov"]]) {
          const rows = snapshot[sourceKey];
          if (!Array.isArray(rows)) throw new Error("MANAGER_KAPP_COLLECTION_REQUIRED:" + sourceKey);
          for (const row of rows) {
            if (!row || row.id == null || String(row.id).trim() === "") {
              throw new Error("MANAGER_KAPP_RECORD_ID_REQUIRED:" + sourceKey);
            }
            const id = String(row.id);
            if (Object.prototype.hasOwnProperty.call(patch[targetKey], id)) {
              if (JSON.stringify(patch[targetKey][id]) !== JSON.stringify(row)) {
                throw new Error("MANAGER_KAPP_DUPLICATE_ID_CONFLICT:" + sourceKey + ":" + id);
              }
              continue;
            }
            patch[targetKey][id] = row;
          }
        }
        return patch;
      }
      function createEmployeeKappRuntimeAdapter2(options) {
        options = options || {};
        const { session, sync, kapp, isSessionCurrent, employeeWriteRuntime, buildEmployeeWriteProjection } = options;
        if (!session || !["manager", "employee"].includes(session.role) || session.emailVerified !== true || session.membershipActive !== true || typeof session.uid !== "string" || !session.uid) {
          throw new Error("KAPP_RUNTIME_SESSION_INVALID");
        }
        if (!sync || !kapp || typeof kapp.snap !== "function" || typeof kapp.applyRemote !== "function" || typeof isSessionCurrent !== "function") {
          throw new TypeError("sync, KAPP bridge and session guard are required");
        }
        if (session.role === "employee" && (!employeeWriteRuntime || typeof employeeWriteRuntime.setBaseline !== "function" || typeof employeeWriteRuntime.commitProjection !== "function" || typeof buildEmployeeWriteProjection !== "function")) {
          throw new TypeError("employee write runtime and projection adapter are required");
        }
        function assertCurrent() {
          if (!isSessionCurrent(session)) {
            const error = new Error("AUTH_SESSION_STALE");
            error.code = "AUTH_SESSION_STALE";
            throw error;
          }
        }
        return Object.freeze({
          publishManagerSnapshot: async function() {
            if (session.role !== "manager" || typeof sync.publishSnapshot !== "function") {
              throw new Error("MANAGER_PUBLISH_NOT_AVAILABLE");
            }
            assertCurrent();
            const snapshot = kapp.snap();
            assertCurrent();
            return sync.publishSnapshot(snapshot);
          },
          refreshManagerOperationalState: async function() {
            if (session.role !== "manager" || typeof sync.mergeOperationalDocuments !== "function") {
              throw new Error("MANAGER_OPERATIONAL_READBACK_NOT_AVAILABLE");
            }
            assertCurrent();
            const base = kapp.snap();
            assertCurrent();
            const merged = await sync.mergeOperationalDocuments(base);
            assertCurrent();
            if (!merged || typeof merged !== "object" || Array.isArray(merged)) {
              throw new Error("MANAGER_OPERATIONAL_MERGE_INVALID");
            }
            const patch = buildManagerKappRemotePatch(merged);
            await kapp.applyRemote(patch);
            assertCurrent();
            return Object.freeze({ applied: true, storeId: session.storeId });
          },
          refreshEmployeeSnapshot: async function() {
            if (session.role !== "employee" || typeof sync.loadEmployeeSnapshot !== "function") {
              throw new Error("EMPLOYEE_READ_NOT_AVAILABLE");
            }
            assertCurrent();
            const snapshot = await sync.loadEmployeeSnapshot();
            assertCurrent();
            if (!snapshot || snapshot.mode !== "employee-store-snapshot" || snapshot.storeId !== session.storeId) {
              throw new Error("EMPLOYEE_STORE_SNAPSHOT_INVALID");
            }
            validateEmployeePayload(snapshot.kappPayload);
            const baseline = buildEmployeeWriteProjection(snapshot.kappPayload, session.storeId);
            await kapp.applyRemote(snapshot.kappPayload);
            assertCurrent();
            employeeWriteRuntime.setBaseline(baseline);
            assertCurrent();
            return Object.freeze({
              applied: true,
              storeId: session.storeId,
              baselineDocuments: baseline.documents.length
            });
          },
          commitEmployeeSnapshot: async function() {
            if (session.role !== "employee") throw new Error("EMPLOYEE_WRITE_ROLE_REQUIRED");
            assertCurrent();
            const current = kapp.snap();
            assertCurrent();
            const projection = buildEmployeeWriteProjection(current, session.storeId);
            const result = await employeeWriteRuntime.commitProjection(projection);
            assertCurrent();
            return result;
          }
        });
      }
      module.exports = { REQUIRED_MAPS, validateEmployeePayload, buildManagerKappRemotePatch, createEmployeeKappRuntimeAdapter: createEmployeeKappRuntimeAdapter2 };
    }
  });

  // js/employee-store-write-plan.js
  var require_employee_store_write_plan = __commonJS({
    "js/employee-store-write-plan.js"(exports, module) {
      "use strict";
      var { createStoreSyncContract } = require_store_sync_contract();
      var { validateEmployeeProjection } = require_employee_projection_guard();
      var OPERATIONAL_DOCUMENT = /^(sales\/[^/]+|sales\/[^/]+\/lines\/[^/]+|inventory\/[^/]+|inventory\/[^/]+\/rolls\/[^/]+|movements\/[^/]+)$/;
      var PRICE_EDIT_DOCUMENT = /^sales\/[^/]+\/priceEdits\/[^/]+$/;
      var SCHEMAS = [
        { pattern: /^sales\/([^/]+)$/, fields: ["id", "no", "ts", "d", "cust", "customerKey", "phone", "kind", "type", "currency", "disc", "note", "void", "rollerJobId"], required: ["id", "no", "ts"], idField: "id" },
        { pattern: /^sales\/[^/]+\/lines\/[^/]+$/, fields: ["mid", "rid", "name", "num", "roll", "external", "q", "p"], required: ["name", "q", "p"] },
        { pattern: /^sales\/[^/]+\/priceEdits\/[^/]+$/, fields: ["lineIndex", "item", "oldPrice", "newPrice", "at"], required: ["lineIndex", "oldPrice", "newPrice", "at"] },
        { pattern: /^inventory\/([^/]+)$/, fields: ["id", "gid", "name", "num", "warehouse", "open", "ws", "rt", "min", "external"], required: ["id", "name"], idField: "id" },
        { pattern: /^inventory\/[^/]+\/rolls\/([^/]+)$/, fields: ["id", "name", "open", "warehouse"], required: ["id", "name"], idField: "id" },
        { pattern: /^movements\/([^/]+)$/, fields: ["id", "mid", "rid", "t", "q", "ts", "d"], required: ["id", "mid", "t", "q"], idField: "id" }
      ];
      function validateExactDocument(relativePath, data) {
        const schema = SCHEMAS.find((item) => item.pattern.test(relativePath));
        if (!schema) throw new Error("EMPLOYEE_DOCUMENT_PATH_NOT_APPROVED");
        const keys = Object.keys(data);
        if (keys.some((key) => !schema.fields.includes(key))) {
          throw new Error("EMPLOYEE_DOCUMENT_FIELD_NOT_APPROVED");
        }
        if (schema.required.some((key) => !Object.hasOwn(data, key) || data[key] == null)) {
          throw new Error("EMPLOYEE_DOCUMENT_REQUIRED_FIELD_MISSING");
        }
        const match = relativePath.match(schema.pattern);
        if (schema.idField && String(data[schema.idField]) !== match[1]) {
          throw new Error("EMPLOYEE_DOCUMENT_ID_MISMATCH");
        }
      }
      function createEmployeeStoreWritePlan(session, projectionResult) {
        const contract = createStoreSyncContract(session);
        if (contract.session.role !== "employee") {
          throw new Error("EMPLOYEE_WRITE_PLAN_ROLE_REQUIRED");
        }
        if (!projectionResult || projectionResult.mode !== "employee-store-document-projection" || projectionResult.readOnly !== true || projectionResult.writesPerformed !== 0 || !Array.isArray(projectionResult.documents)) {
          throw new Error("EMPLOYEE_DOCUMENT_PROJECTION_INVALID");
        }
        if (projectionResult.storeId !== contract.session.storeId) {
          throw new Error("EMPLOYEE_STORE_SCOPE_MISMATCH");
        }
        const prefix = "stores/" + contract.session.storeId + "/";
        const seen = /* @__PURE__ */ new Set();
        const writes = [];
        for (const document of projectionResult.documents) {
          if (!document || typeof document.path !== "string" || !document.path.startsWith(prefix) || !document.data || typeof document.data !== "object" || Array.isArray(document.data)) {
            throw new Error("EMPLOYEE_DOCUMENT_INVALID");
          }
          const relativePath = document.path.slice(prefix.length);
          if (seen.has(relativePath)) throw new Error("DUPLICATE_EMPLOYEE_WRITE_PATH");
          seen.add(relativePath);
          validateEmployeeProjection(document.data);
          if (/^customerAccounts\/[^/]+$/.test(relativePath)) {
            throw new Error("EMPLOYEE_CUSTOMER_IDENTITY_WRITE_FORBIDDEN");
          }
          validateExactDocument(relativePath, document.data);
          if (OPERATIONAL_DOCUMENT.test(relativePath)) {
            writes.push(Object.freeze({
              operation: "set",
              path: document.path,
              data: document.data
            }));
            continue;
          }
          if (PRICE_EDIT_DOCUMENT.test(relativePath)) {
            writes.push(Object.freeze({
              operation: "create",
              path: document.path,
              data: document.data
            }));
            continue;
          }
          throw new Error("EMPLOYEE_DOCUMENT_PATH_NOT_APPROVED");
        }
        return Object.freeze({
          mode: "employee-store-write-plan",
          storeId: contract.session.storeId,
          executed: false,
          writes: Object.freeze(writes)
        });
      }
      module.exports = { createEmployeeStoreWritePlan };
    }
  });

  // js/employee-firestore-adapter.js
  var require_employee_firestore_adapter = __commonJS({
    "js/employee-firestore-adapter.js"(exports, module) {
      "use strict";
      var { createStoreSyncContract } = require_store_sync_contract();
      var { createEmployeeStoreWritePlan } = require_employee_store_write_plan();
      function createEmployeeFirestoreAdapter(options) {
        options = options || {};
        const { db, auth, sdk, session } = options;
        if (!db || !auth || !sdk) throw new TypeError("db, auth and sdk are required");
        for (const name of ["doc", "getDoc", "writeBatch"]) {
          if (typeof sdk[name] !== "function") throw new TypeError("sdk." + name + " is required");
        }
        const contract = createStoreSyncContract(session);
        if (contract.session.role !== "employee") throw new Error("EMPLOYEE_ADAPTER_ROLE_REQUIRED");
        function assertAuthIdentity() {
          const user = auth.currentUser;
          if (!user || user.uid !== contract.session.uid) throw new Error("AUTH_SESSION_MISMATCH");
          if (user.emailVerified !== true) throw new Error("AUTH_EMAIL_UNVERIFIED");
          if (typeof user.email !== "string" || user.email.toLowerCase() !== String(session.email || "").toLowerCase()) {
            throw new Error("AUTH_EMAIL_MISMATCH");
          }
          return user;
        }
        async function verifyMembership() {
          const user = assertAuthIdentity();
          const ref = sdk.doc(db, "stores", contract.session.storeId, "members", contract.session.uid);
          const snapshot = await sdk.getDoc(ref);
          if (!snapshot || snapshot.exists() !== true) throw new Error("MEMBERSHIP_NOT_FOUND");
          const member = snapshot.data();
          if (!member || member.uid !== user.uid || String(member.email || "").toLowerCase() !== user.email.toLowerCase() || member.role !== "employee" || member.active !== true) {
            throw new Error("MEMBERSHIP_NOT_ACTIVE_EMPLOYEE");
          }
          assertAuthIdentity();
          return Object.freeze({ uid: user.uid, storeId: contract.session.storeId, role: "employee" });
        }
        async function commitWritePlan(writePlan) {
          await verifyMembership();
          if (!writePlan || writePlan.mode !== "employee-store-write-plan" || writePlan.executed !== false || writePlan.storeId !== contract.session.storeId || !Array.isArray(writePlan.writes)) {
            throw new Error("EMPLOYEE_WRITE_PLAN_INVALID");
          }
          const documents = writePlan.writes.map((item) => {
            if (!item || typeof item.path !== "string" || !item.data || typeof item.data !== "object" || Array.isArray(item.data)) {
              throw new Error("EMPLOYEE_WRITE_ENTRY_INVALID");
            }
            return { path: item.path, data: item.data };
          });
          const rebuilt = createEmployeeStoreWritePlan(session, {
            mode: "employee-store-document-projection",
            storeId: contract.session.storeId,
            readOnly: true,
            writesPerformed: 0,
            documents
          });
          if (rebuilt.writes.length !== writePlan.writes.length || rebuilt.writes.some((item, index) => item.operation !== writePlan.writes[index].operation)) {
            throw new Error("EMPLOYEE_WRITE_PLAN_OPERATION_MISMATCH");
          }
          assertAuthIdentity();
          const batch = sdk.writeBatch(db);
          for (const item of rebuilt.writes) {
            const ref = sdk.doc(db, item.path);
            batch.set(ref, item.data);
          }
          await batch.commit();
          return Object.freeze({
            committed: true,
            storeId: contract.session.storeId,
            writeCount: rebuilt.writes.length
          });
        }
        return Object.freeze({
          session: contract.session,
          verifyMembership,
          commitWritePlan
        });
      }
      module.exports = { createEmployeeFirestoreAdapter };
    }
  });

  // js/employee-operational-delta.js
  var require_employee_operational_delta = __commonJS({
    "js/employee-operational-delta.js"(exports, module) {
      "use strict";
      var { validateEmployeeProjection } = require_employee_projection_guard();
      var ALLOWED = /^(sales\/[^/]+(?:\/lines\/[^/]+)?|sales\/[^/]+\/priceEdits\/[^/]+|inventory\/[^/]+(?:\/rolls\/[^/]+)?|movements\/[^/]+)$/;
      function stable(value) {
        if (value === null || typeof value !== "object") return JSON.stringify(value);
        if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
        return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
      }
      function mapDocuments(documents, label) {
        if (!Array.isArray(documents)) throw new Error("EMPLOYEE_DELTA_DOCUMENTS_REQUIRED:" + label);
        const out = /* @__PURE__ */ new Map();
        for (const item of documents) {
          if (!item || typeof item.path !== "string" || !item.path.startsWith("stores/") || !item.data || typeof item.data !== "object" || Array.isArray(item.data)) {
            throw new Error("EMPLOYEE_DELTA_DOCUMENT_INVALID:" + label);
          }
          const relative = item.path.slice(item.path.indexOf("/", 7) + 1);
          if (!ALLOWED.test(relative)) continue;
          validateEmployeeProjection(item.data);
          if (out.has(item.path)) throw new Error("EMPLOYEE_DELTA_DUPLICATE_PATH:" + item.path);
          out.set(item.path, item.data);
        }
        return out;
      }
      function validatePriceChangeAudit(previous, next, storeId) {
        const prefix = "stores/" + storeId + "/sales/";
        const lineChanges = /* @__PURE__ */ new Map();
        for (const [path, data] of next) {
          const match = path.match(/^stores\/[^/]+\/sales\/([^/]+)\/lines\/([^/]+)$/);
          if (!match) continue;
          const old = previous.get(path);
          if (old && Number(old.p) !== Number(data.p)) {
            lineChanges.set(match[1] + "|" + match[2], {
              saleId: match[1],
              lineId: match[2],
              oldPrice: Number(old.p),
              newPrice: Number(data.p)
            });
          }
        }
        const editsByLine = /* @__PURE__ */ new Map();
        for (const [path, edit] of next) {
          const match = path.match(/^stores\/[^/]+\/sales\/([^/]+)\/priceEdits\/([^/]+)$/);
          if (!match || previous.has(path)) continue;
          if (!Number.isInteger(Number(edit.lineIndex)) || Number(edit.lineIndex) < 0 || !Number.isFinite(Number(edit.oldPrice)) || !Number.isFinite(Number(edit.newPrice)) || Number(edit.oldPrice) === Number(edit.newPrice) || !Number.isFinite(Number(edit.at))) {
            throw new Error("EMPLOYEE_PRICE_EDIT_AUDIT_INVALID:" + path);
          }
          const lineId = "line-" + String(Number(edit.lineIndex)).padStart(6, "0");
          const linePath = prefix + match[1] + "/lines/" + lineId;
          const oldLine = previous.get(linePath);
          const currentLine = next.get(linePath);
          if (!oldLine || !currentLine) {
            throw new Error("EMPLOYEE_PRICE_EDIT_LINE_NOT_FOUND:" + path);
          }
          const key = match[1] + "|" + lineId;
          if (!editsByLine.has(key)) editsByLine.set(key, []);
          editsByLine.get(key).push({ path, edit });
        }
        for (const [key, edits] of editsByLine) {
          edits.sort((a, b) => a.path.localeCompare(b.path));
          const [saleId, lineId] = key.split("|");
          const linePath = prefix + saleId + "/lines/" + lineId;
          const oldLine = previous.get(linePath);
          const currentLine = next.get(linePath);
          let expected = Number(oldLine.p);
          for (const { path, edit } of edits) {
            if (Number(edit.oldPrice) !== expected) {
              throw new Error("EMPLOYEE_PRICE_EDIT_AUDIT_CHAIN_INVALID:" + path);
            }
            expected = Number(edit.newPrice);
          }
          if (expected !== Number(currentLine.p)) {
            throw new Error("EMPLOYEE_PRICE_EDIT_AUDIT_FINAL_PRICE_MISMATCH:" + linePath);
          }
        }
        for (const [key] of lineChanges) {
          if (!editsByLine.has(key)) {
            throw new Error("EMPLOYEE_PRICE_CHANGE_REQUIRES_AUDIT_ENTRY:" + key);
          }
        }
      }
      function createEmployeeOperationalDelta(previousDocuments, nextDocuments, storeId) {
        if (typeof storeId !== "string" || !storeId.trim() || storeId.includes("/")) {
          throw new Error("EMPLOYEE_DELTA_STORE_ID_REQUIRED");
        }
        const prefix = "stores/" + storeId + "/";
        const previous = mapDocuments(previousDocuments, "previous");
        const next = mapDocuments(nextDocuments, "next");
        for (const path of [...previous.keys(), ...next.keys()]) {
          if (!path.startsWith(prefix)) throw new Error("EMPLOYEE_DELTA_STORE_SCOPE_MISMATCH");
        }
        validatePriceChangeAudit(previous, next, storeId);
        const writes = [];
        for (const [path, data] of next) {
          const old = previous.get(path);
          const relative = path.slice(prefix.length);
          if (old !== void 0 && stable(old) !== stable(data)) {
            if (/^sales\/[^/]+$/.test(relative)) {
              throw new Error("EMPLOYEE_SAVED_SALE_HEADER_IMMUTABLE");
            }
            if (/^sales\/[^/]+\/lines\/[^/]+$/.test(relative)) {
              const changed = new Set([...Object.keys(old), ...Object.keys(data)].filter((key) => stable(old[key]) !== stable(data[key])));
              if ([...changed].some((key) => key !== "p")) {
                throw new Error("EMPLOYEE_SAVED_SALE_LINE_ONLY_PRICE_EDITABLE");
              }
            }
            if (/^movements\/[^/]+$/.test(relative)) {
              throw new Error("EMPLOYEE_MOVEMENT_HISTORY_IMMUTABLE");
            }
          }
          if (old === void 0 || stable(old) !== stable(data)) {
            const isPriceEdit = /\/priceEdits\//.test(path);
            if (isPriceEdit && old !== void 0) {
              throw new Error("EMPLOYEE_PRICE_EDIT_HISTORY_IMMUTABLE");
            }
            writes.push(Object.freeze({
              operation: isPriceEdit ? "create" : "set",
              path,
              data
            }));
          }
        }
        for (const path of previous.keys()) {
          if (!next.has(path)) throw new Error("EMPLOYEE_DELETE_REQUIRES_AUDITED_VOID:" + path);
        }
        return Object.freeze({
          mode: "employee-operational-delta",
          storeId,
          writes: Object.freeze(writes)
        });
      }
      module.exports = { createEmployeeOperationalDelta };
    }
  });

  // js/employee-operational-write-runtime.js
  var require_employee_operational_write_runtime = __commonJS({
    "js/employee-operational-write-runtime.js"(exports, module) {
      "use strict";
      var { createEmployeeOperationalDelta } = require_employee_operational_delta();
      var { createEmployeeStoreWritePlan } = require_employee_store_write_plan();
      function createEmployeeOperationalWriteRuntime(options) {
        options = options || {};
        const { session, firestoreAdapter, isSessionCurrent } = options;
        if (!session || session.role !== "employee" || session.emailVerified !== true || session.membershipActive !== true || typeof session.uid !== "string" || !session.uid || typeof session.storeId !== "string" || !session.storeId) {
          throw new Error("EMPLOYEE_OPERATIONAL_WRITE_SESSION_REQUIRED");
        }
        if (!firestoreAdapter || typeof firestoreAdapter.commitWritePlan !== "function" || typeof isSessionCurrent !== "function") {
          throw new TypeError("employee Firestore adapter and session guard are required");
        }
        let baseline = null;
        function assertCurrent() {
          if (!isSessionCurrent(session)) {
            const error = new Error("AUTH_SESSION_STALE");
            error.code = "AUTH_SESSION_STALE";
            throw error;
          }
        }
        function normalizeProjection(value) {
          if (!value || value.mode !== "employee-store-document-projection" || value.storeId !== session.storeId || value.readOnly !== true || value.writesPerformed !== 0 || !Array.isArray(value.documents)) {
            throw new Error("EMPLOYEE_WRITE_PROJECTION_INVALID");
          }
          return value.documents;
        }
        function setBaseline(projection) {
          assertCurrent();
          baseline = normalizeProjection(projection).map((x) => ({ path: x.path, data: x.data }));
          return Object.freeze({ baselineDocuments: baseline.length });
        }
        async function commitProjection(projection) {
          assertCurrent();
          if (!baseline) throw new Error("EMPLOYEE_WRITE_BASELINE_REQUIRED");
          const next = normalizeProjection(projection);
          const delta = createEmployeeOperationalDelta(baseline, next, session.storeId);
          if (delta.writes.length === 0) return Object.freeze({ committed: true, writeCount: 0, unchanged: true });
          const plan = createEmployeeStoreWritePlan(session, {
            mode: "employee-store-document-projection",
            storeId: session.storeId,
            readOnly: true,
            writesPerformed: 0,
            documents: delta.writes.map((item) => ({ path: item.path, data: item.data }))
          });
          if (plan.writes.length !== delta.writes.length) throw new Error("EMPLOYEE_WRITE_PLAN_INCOMPLETE");
          assertCurrent();
          const result = await firestoreAdapter.commitWritePlan(plan);
          if (!result || result.committed !== true) throw new Error("EMPLOYEE_WRITE_COMMIT_UNCONFIRMED");
          baseline = next.map((x) => ({ path: x.path, data: x.data }));
          assertCurrent();
          return Object.freeze({ ...result, deltaCount: delta.writes.length });
        }
        return Object.freeze({ setBaseline, commitProjection, baselineCount: () => baseline ? baseline.length : 0 });
      }
      module.exports = { createEmployeeOperationalWriteRuntime };
    }
  });

  // js/employee-kapp-write-projection-adapter.js
  var require_employee_kapp_write_projection_adapter = __commonJS({
    "js/employee-kapp-write-projection-adapter.js"(exports, module) {
      "use strict";
      var { buildEmployeeStoreDocuments } = require_employee_store_document_adapter();
      function records(value, label) {
        if (Array.isArray(value)) return value;
        if (!value || typeof value !== "object") throw new Error("EMPLOYEE_KAPP_WRITE_COLLECTION_INVALID:" + label);
        return Object.entries(value).map(([id, row]) => {
          if (!row || typeof row !== "object" || Array.isArray(row)) {
            throw new Error("EMPLOYEE_KAPP_WRITE_RECORD_INVALID:" + label + ":" + id);
          }
          return { ...row, id: row.id == null ? id : row.id };
        });
      }
      function createEmployeeKappWriteProjection(snapshot, storeId) {
        if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
          throw new Error("EMPLOYEE_KAPP_WRITE_SNAPSHOT_REQUIRED");
        }
        const sales = records(snapshot.sal, "sales").filter((sale) => sale.type !== "customerAccount").map((sale) => {
          const { paid, ...header } = sale;
          return {
            ...header,
            lines: Array.isArray(sale.lines) ? sale.lines.map(({ id, c, buy, ...line }) => line) : sale.lines,
            priceEdits: Array.isArray(sale.priceEdits) ? sale.priceEdits.map(({ id, ...edit }) => edit) : sale.priceEdits
          };
        });
        const inventory = records(snapshot.stk, "inventory").map((material) => {
          const { buy, cost, purchaseCost, ...safeMaterial } = material;
          return {
            ...safeMaterial,
            rolls: Array.isArray(material.rolls) ? material.rolls.map((roll) => {
              const { buy: rollBuy, cost: rollCost, purchaseCost: rollPurchaseCost, ...safeRoll } = roll;
              return safeRoll;
            }) : material.rolls
          };
        });
        const collections = {
          jobs: {},
          fabs: [],
          cats: [],
          whf: [],
          whs: [],
          invg: [],
          inv: [],
          stkg: [],
          sal: sales,
          stk: inventory,
          mov: records(snapshot.mov, "movements"),
          customerAccounts: []
        };
        const built = buildEmployeeStoreDocuments({ employee: { collections } }, storeId);
        const documents = built.documents.filter(
          (item) => /^stores\/[^/]+\/(sales|inventory|movements)\//.test(item.path)
        );
        return Object.freeze({
          mode: "employee-store-document-projection",
          storeId: built.storeId,
          readOnly: true,
          writesPerformed: 0,
          documents: Object.freeze(documents)
        });
      }
      module.exports = { createEmployeeKappWriteProjection, records };
    }
  });

  // js/employee-kapp-store-runtime.js
  var require_employee_kapp_store_runtime = __commonJS({
    "js/employee-kapp-store-runtime.js"(exports, module) {
      "use strict";
      var { createEmployeeStoreSync: createEmployeeStoreSync2 } = require_employee_store_sync_factory();
      var { createEmployeeKappRuntimeAdapter: createEmployeeKappRuntimeAdapter2 } = require_employee_kapp_runtime_adapter();
      var { createEmployeeFirestoreAdapter } = require_employee_firestore_adapter();
      var { createEmployeeOperationalWriteRuntime } = require_employee_operational_write_runtime();
      var { createEmployeeKappWriteProjection } = require_employee_kapp_write_projection_adapter();
      function createEmployeeKappStoreRuntime2(options) {
        options = options || {};
        const { session, db, auth, sdk, kapp, isSessionCurrent } = options;
        if (!session || session.emailVerified !== true || session.membershipActive !== true || !["manager", "employee"].includes(session.role)) {
          throw new Error("AUTHORIZED_STORE_SESSION_REQUIRED");
        }
        if (!db || !auth || !sdk || !kapp || typeof isSessionCurrent !== "function") {
          throw new TypeError("db, auth, sdk, KAPP and session guard are required");
        }
        const sync = createEmployeeStoreSync2({
          session,
          db,
          auth,
          sdk,
          adaptSnapshot: options.adaptSnapshot,
          buildPublicationPlan: options.buildPublicationPlan
        });
        const employeeWriteRuntime = session.role === "employee" ? createEmployeeOperationalWriteRuntime({
          session,
          isSessionCurrent,
          firestoreAdapter: createEmployeeFirestoreAdapter({ db, auth, sdk, session })
        }) : null;
        return createEmployeeKappRuntimeAdapter2({
          session,
          sync,
          kapp,
          isSessionCurrent,
          employeeWriteRuntime,
          buildEmployeeWriteProjection: session.role === "employee" ? createEmployeeKappWriteProjection : void 0
        });
      }
      module.exports = { createEmployeeKappStoreRuntime: createEmployeeKappStoreRuntime2 };
    }
  });

  // js/employee-browser-runtime.js
  var require_employee_browser_runtime = __commonJS({
    "js/employee-browser-runtime.js"(exports, module) {
      "use strict";
      function createEmployeeBrowserRuntime2(options) {
        options = options || {};
        for (const key of [
          "initializeFirebase",
          "createAuthController",
          "createScriptLoader",
          "createStoreRuntime",
          "getKapp",
          "prepareStorage",
          "loadScript",
          "onState"
        ]) {
          if (typeof options[key] !== "function") throw new TypeError(key + " callback required");
        }
        let firebase = null, authController = null, activeSession = null;
        let loader = null, storeRuntime = null, saveHook = null, generation = 0, activeTicket = null, started = false;
        function emit(state) {
          options.onState(Object.freeze(state));
        }
        function stopRuntime() {
          generation++;
          if (saveHook && typeof saveHook.stop === "function") saveHook.stop();
          saveHook = null;
          activeSession = null;
          activeTicket = null;
          storeRuntime = null;
          loader = null;
          if (typeof options.stopStoreRuntime === "function") options.stopStoreRuntime();
        }
        function isCurrent(session, ticket) {
          const user = firebase && firebase.auth && firebase.auth.currentUser;
          return started && ticket === generation && !!activeSession && activeSession.uid === session.uid && activeSession.storeId === session.storeId && activeSession.role === session.role && !!user && user.uid === session.uid && user.emailVerified === true;
        }
        async function authorize(session) {
          stopRuntime();
          const ticket = generation;
          activeTicket = ticket;
          activeSession = session;
          emit({ status: "runtime-loading", uid: session.uid, role: session.role });
          loader = options.createScriptLoader({
            loadScript: options.loadScript,
            prepareStorage: options.prepareStorage,
            isSessionCurrent: (candidate) => isCurrent(candidate, ticket),
            startStoreSync: async (candidate) => {
              if (!isCurrent(candidate, ticket)) throw new Error("AUTH_SESSION_STALE");
              const kapp = options.getKapp();
              if (!kapp) throw new Error("KAPP_NOT_READY");
              storeRuntime = options.createStoreRuntime({
                session: candidate,
                db: firebase.db,
                auth: firebase.auth,
                sdk: firebase.firestoreSdk,
                kapp,
                isSessionCurrent: (value) => isCurrent(value, ticket)
              });
              if (candidate.role === "manager") {
                if (typeof storeRuntime.refreshManagerOperationalState !== "function") {
                  throw new Error("MANAGER_OPERATIONAL_READBACK_NOT_AVAILABLE");
                }
                await storeRuntime.refreshManagerOperationalState();
                await storeRuntime.publishManagerSnapshot();
              } else {
                await storeRuntime.refreshEmployeeSnapshot();
                if (typeof options.installEmployeeSaveHook === "function") {
                  saveHook = options.installEmployeeSaveHook({
                    session: candidate,
                    commit: async () => {
                      if (!isCurrent(candidate, ticket)) throw new Error("AUTH_SESSION_STALE");
                      if (!storeRuntime || typeof storeRuntime.commitEmployeeSnapshot !== "function") {
                        throw new Error("EMPLOYEE_WRITE_RUNTIME_NOT_AVAILABLE");
                      }
                      const result = await storeRuntime.commitEmployeeSnapshot();
                      if (!isCurrent(candidate, ticket)) throw new Error("AUTH_SESSION_STALE");
                      return result;
                    }
                  });
                }
              }
              if (!isCurrent(candidate, ticket)) throw new Error("AUTH_SESSION_STALE");
            }
          });
          await loader.start(session);
        }
        function handleAuthState(state) {
          if (state.state === "ready" && state.session) return;
          if (state.state === "signed-out" || state.state === "stopped" || state.state === "access-denied" || state.state === "email-unverified" || state.state === "error") stopRuntime();
        }
        async function start() {
          if (started) throw new Error("BROWSER_RUNTIME_ALREADY_STARTED");
          started = true;
          try {
            firebase = await options.initializeFirebase();
            if (!firebase || !firebase.auth || !firebase.db || !firebase.authSdk || !firebase.firestoreSdk) throw new Error("FIREBASE_SINGLETON_INVALID");
            authController = options.createAuthController({
              firebase,
              onState: (state) => {
                handleAuthState(state);
                emit(state);
              },
              onAuthorized: authorize
            });
            authController.start();
            return Object.freeze({ status: "started" });
          } catch (error) {
            started = false;
            stopRuntime();
            emit({ status: "error", error: String(error && (error.code || error.message) || error) });
            throw error;
          }
        }
        async function stop() {
          started = false;
          stopRuntime();
          if (authController) authController.stop();
          authController = null;
          firebase = null;
          emit({ status: "stopped" });
        }
        function authCall(method, args) {
          if (!authController || typeof authController[method] !== "function") {
            throw new Error("AUTH_CONTROLLER_METHOD_UNAVAILABLE:" + method);
          }
          return authController[method].apply(authController, args || []);
        }
        return Object.freeze({
          start,
          stop,
          signIn: (email, password) => authCall("signIn", [email, password]),
          unlockPersistedSession: () => {
            const user = firebase && firebase.auth && firebase.auth.currentUser;
            if (!user || !user.uid) throw new Error("PERSISTED_FIREBASE_SESSION_REQUIRED");
            return authCall("authorize", [user]);
          },
          createEmployeeAccount: (email, password) => authCall("createEmployeeAccount", [email, password]),
          createManagerAccount: (email, password) => authCall("createManagerAccount", [email, password]),
          resetPassword: (email) => authCall("resetPassword", [email]),
          resendVerification: () => authCall("resendVerification"),
          refreshVerification: () => authCall("refreshVerification"),
          signOut: async () => {
            if (saveHook && typeof saveHook.flush === "function") {
              let result;
              do {
                result = await saveHook.flush();
                if (!result || result.committed !== true) {
                  const error = result && result.error || new Error("EMPLOYEE_PENDING_CHANGES_NOT_SAVED");
                  throw error;
                }
              } while (typeof saveHook.pending === "function" && saveHook.pending());
            }
            return authCall("signOut");
          },
          commitEmployeeSnapshot: async () => {
            if (!activeSession || activeSession.role !== "employee" || !storeRuntime || typeof storeRuntime.commitEmployeeSnapshot !== "function") {
              throw new Error("EMPLOYEE_WRITE_RUNTIME_NOT_AVAILABLE");
            }
            const session = activeSession, ticket = activeTicket;
            if (!isCurrent(session, ticket)) throw new Error("AUTH_SESSION_STALE");
            const result = await storeRuntime.commitEmployeeSnapshot();
            if (!isCurrent(session, ticket)) throw new Error("AUTH_SESSION_STALE");
            return result;
          },
          status: () => Object.freeze({
            started,
            uid: activeSession && activeSession.uid || null,
            role: activeSession && activeSession.role || null,
            runtimeLoaded: !!loader && !!activeSession && activeTicket !== null && isCurrent(activeSession, activeTicket) && loader.loaded().length > 0 && !loader.failed(),
            loadedScripts: loader && typeof loader.loaded === "function" ? loader.loaded().length : 0
          })
        });
      }
      module.exports = { createEmployeeBrowserRuntime: createEmployeeBrowserRuntime2 };
    }
  });

  // js/employee-kapp-save-hook.js
  var require_employee_kapp_save_hook = __commonJS({
    "js/employee-kapp-save-hook.js"(exports, module) {
      "use strict";
      function createEmployeeKappSaveHook2(options) {
        options = options || {};
        const { target, commit } = options;
        if (!target || typeof target !== "object" || typeof commit !== "function") {
          throw new TypeError("target and employee commit callback are required");
        }
        const delayMs = Number.isFinite(options.delayMs) && options.delayMs >= 0 ? options.delayMs : 500;
        const scheduleTimer = options.setTimeout || setTimeout;
        const cancelTimer = options.clearTimeout || clearTimeout;
        const onError = typeof options.onError === "function" ? options.onError : function() {
        };
        const previous = target.__ks;
        let timer = null, inFlight = null, queued = false, stopped = false;
        function schedule() {
          if (stopped || target.__ksApplying) return;
          if (inFlight) {
            queued = true;
            return;
          }
          if (timer !== null) cancelTimer(timer);
          timer = scheduleTimer(function() {
            timer = null;
            flush();
          }, delayMs);
        }
        function flush() {
          if (stopped) return Promise.resolve({ skipped: true });
          if (timer !== null) {
            cancelTimer(timer);
            timer = null;
          }
          if (inFlight) {
            queued = true;
            return inFlight;
          }
          inFlight = Promise.resolve().then(commit).catch(function(error) {
            try {
              onError(error);
            } catch (_) {
            }
            return Object.freeze({ committed: false, error });
          }).finally(function() {
            inFlight = null;
            if (queued && !stopped) {
              queued = false;
              schedule();
            }
          });
          return inFlight;
        }
        target.__ks = schedule;
        return Object.freeze({
          flush,
          stop: function() {
            if (stopped) return;
            stopped = true;
            queued = false;
            if (timer !== null) cancelTimer(timer);
            timer = null;
            if (target.__ks === schedule) {
              if (previous === void 0) delete target.__ks;
              else target.__ks = previous;
            }
          },
          pending: function() {
            return timer !== null || !!inFlight || queued;
          }
        });
      }
      module.exports = { createEmployeeKappSaveHook: createEmployeeKappSaveHook2 };
    }
  });

  // js/employee-app-bootstrap.js
  var require_employee_app_bootstrap = __commonJS({
    "js/employee-app-bootstrap.js"(exports, module) {
      "use strict";
      function createEmployeeAppBootstrap2(options) {
        options = options || {};
        const root = options.root || (typeof window !== "undefined" ? window : null);
        const document = options.document || root && root.document;
        const modules = options.modules || root && root.KHEmployeeBrowserModules;
        const config = options.firebaseConfig;
        if (!root || !document || !modules || !config) {
          throw new TypeError("browser root, document, employee modules and Firebase config are required");
        }
        for (const name of [
          "createEmployeeAuthComposition",
          "createEmployeeLoginView",
          "createEmployeeFirebaseAuthController",
          "createEmployeeDeviceUnlock",
          "createEmployeeKappStoreRuntime",
          "createManagerInvitationAdapter",
          "createEmployeeKappSaveHook"
        ]) {
          if (typeof modules[name] !== "function") throw new TypeError("employee module missing: " + name);
        }
        const authRoot = options.authRoot || document.getElementById("employeeAuth");
        const appRoot = options.appRoot || document.getElementById("khushfaApp");
        if (!authRoot || !appRoot) throw new Error("EMPLOYEE_AUTH_OR_APP_ROOT_MISSING");
        const inviteRoot = options.inviteRoot || document.getElementById("employeeManagerTools");
        const inviteEmail = inviteRoot && inviteRoot.querySelector("[data-invite-email]");
        const inviteResult = inviteRoot && inviteRoot.querySelector("[data-invite-result]");
        const employeeList = inviteRoot && inviteRoot.querySelector("[data-employee-list]");
        const inviteButton = inviteRoot && inviteRoot.querySelector("[data-invite-create]");
        const inviteRefresh = inviteRoot && inviteRoot.querySelector("[data-employee-refresh]");
        const managerSyncButton = inviteRoot && inviteRoot.querySelector("[data-manager-sync]");
        const employeeSyncButton = document.getElementById("employeeSyncButton");
        const inviteContext = options.inviteContext || (function() {
          const params = new URLSearchParams(root.location && root.location.search || "");
          const storeId = params.get("storeId");
          const inviteId = params.get("inviteId");
          return storeId && inviteId ? Object.freeze({ storeId, inviteId }) : null;
        })();
        let firebase = null;
        let activeStoreRuntime = null;
        let activeSaveHook = null;
        let managerInvitationAdapter = null;
        let activeSession = null;
        let composition = null;
        let started = false;
        const deviceUnlock = modules.createEmployeeDeviceUnlock({ root });
        let deviceUnlockPanel = null;
        let deviceUnlockButton = null;
        let deviceUnlockStatus = null;
        let deviceEnrollButton = null;
        function setStatus(message) {
          if (inviteResult) inviteResult.textContent = String(message || "");
        }
        function setEmployeeSaveStatus(message) {
          const node = document.getElementById("employeeSaveStatus");
          if (node) {
            node.hidden = false;
            node.textContent = String(message || "");
          } else if (typeof root.alert === "function") root.alert(String(message || "\u062A\u0639\u0630\u0631 \u062D\u0641\u0638 \u0627\u0644\u062A\u0639\u062F\u064A\u0644\u0627\u062A."));
        }
        function randomId() {
          if (root.crypto && typeof root.crypto.randomUUID === "function") return root.crypto.randomUUID();
          if (!root.crypto || typeof root.crypto.getRandomValues !== "function") {
            throw new Error("SECURE_RANDOM_ID_UNAVAILABLE");
          }
          const bytes = new Uint8Array(16);
          root.crypto.getRandomValues(bytes);
          return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
        }
        function ensureDeviceUnlockPanel() {
          if (deviceUnlockPanel) return;
          const card = authRoot.querySelector(".auth-card") || authRoot;
          const form = authRoot.querySelector("[data-auth-form]");
          deviceUnlockPanel = document.createElement("div");
          deviceUnlockPanel.className = "kh-device-unlock-panel";
          deviceUnlockPanel.hidden = true;
          deviceUnlockStatus = document.createElement("p");
          deviceUnlockStatus.setAttribute("role", "status");
          deviceUnlockStatus.setAttribute("aria-live", "polite");
          deviceUnlockStatus.hidden = true;
          deviceUnlockButton = document.createElement("button");
          deviceUnlockButton.type = "button";
          deviceUnlockButton.className = "kh-device-unlock-button";
          deviceUnlockButton.setAttribute("aria-label", "\u0627\u0644\u062A\u062D\u0642\u0642 \u0628\u0627\u0644\u0628\u0635\u0645\u0629");
          deviceUnlockButton.setAttribute("title", "\u0627\u0644\u062A\u062D\u0642\u0642 \u0628\u0627\u0644\u0628\u0635\u0645\u0629");
          const fingerprintIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          fingerprintIcon.setAttribute("viewBox", "0 0 48 48");
          fingerprintIcon.setAttribute("aria-hidden", "true");
          fingerprintIcon.setAttribute("focusable", "false");
          fingerprintIcon.classList.add("kh-device-fingerprint-icon");
          const paths = [
            "M24 5.5c-9.1 0-16.5 7.4-16.5 16.5",
            "M24 11c-6.1 0-11 4.9-11 11",
            "M24 16.5a5.5 5.5 0 0 0-5.5 5.5",
            "M24 5.5c9.1 0 16.5 7.4 16.5 16.5",
            "M24 11c6.1 0 11 4.9 11 11",
            "M24 22v4.5c0 6.5-1.1 11.1-3.4 15",
            "M18.5 25c0 6.1-1.1 10.3-3.2 13.6",
            "M29.5 25c0 5.3.7 9.2 2.5 12.5",
            "M35 25c0 3.7.5 6.6 1.6 9",
            "M13 27c-.2 2.8-.8 5.2-1.8 7.4"
          ];
          paths.forEach((d) => {
            const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
            path.setAttribute("d", d);
            fingerprintIcon.appendChild(path);
          });
          deviceUnlockButton.appendChild(fingerprintIcon);
          deviceUnlockButton.addEventListener("click", async () => {
            const user = firebase && firebase.auth && firebase.auth.currentUser;
            if (!user || !user.uid) {
              deviceUnlockStatus.textContent = "\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u062C\u0644\u0633\u0629. \u0633\u062C\u0651\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0628\u0627\u0644\u0628\u0631\u064A\u062F \u0648\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631.";
              deviceUnlockStatus.hidden = false;
              return;
            }
            deviceUnlockButton.disabled = true;
            deviceUnlockStatus.hidden = true;
            try {
              await deviceUnlock.unlock(user.uid);
              await composition.runtime.unlockPersistedSession();
            } catch (error) {
              deviceUnlockStatus.textContent = "\u062A\u0639\u0630\u0631 \u0627\u0644\u062A\u062D\u0642\u0642 \u0628\u0627\u0644\u0628\u0635\u0645\u0629. \u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0628\u0631\u064A\u062F \u0648\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631. " + String(error && (error.code || error.message) || error);
              deviceUnlockStatus.hidden = false;
            } finally {
              deviceUnlockButton.disabled = false;
            }
          });
          deviceUnlockPanel.appendChild(deviceUnlockButton);
          deviceUnlockPanel.appendChild(deviceUnlockStatus);
          if (form && form.parentNode === card) card.insertBefore(deviceUnlockPanel, form);
          else card.insertBefore(deviceUnlockPanel, card.firstChild);
        }
        function offerDeviceEnrollment(session) {
          if (!deviceUnlock.supported()) return;
          const brand = document.querySelector("main .brand");
          if (!brand) return;
          deviceUnlock.hasCredential(session.uid).then((hasCredential) => {
            if (hasCredential || !activeSession || activeSession.uid !== session.uid || deviceEnrollButton) return;
            deviceEnrollButton = document.createElement("button");
            deviceEnrollButton.type = "button";
            deviceEnrollButton.className = "kh-device-enroll-button";
            deviceEnrollButton.textContent = "\u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0628\u0627\u0644\u0628\u0635\u0645\u0629 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u062C\u0647\u0627\u0632";
            deviceEnrollButton.addEventListener("click", async () => {
              deviceEnrollButton.disabled = true;
              try {
                await deviceUnlock.enroll(session.uid);
                deviceEnrollButton.textContent = "\u062A\u0645 \u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0628\u0627\u0644\u0628\u0635\u0645\u0629";
                deviceEnrollButton.disabled = true;
              } catch (error) {
                deviceEnrollButton.disabled = false;
                if (typeof root.alert === "function") root.alert("\u062A\u0639\u0630\u0631 \u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0628\u0627\u0644\u0628\u0635\u0645\u0629: " + String(error && (error.code || error.message) || error));
              }
            });
            brand.appendChild(deviceEnrollButton);
          }).catch(() => {
          });
        }
        function refreshDeviceUnlockAvailability() {
          const user = firebase && firebase.auth && firebase.auth.currentUser;
          if (!user || !user.uid || !deviceUnlock.supported()) {
            if (deviceUnlockPanel) deviceUnlockPanel.hidden = true;
            return;
          }
          ensureDeviceUnlockPanel();
          deviceUnlock.hasCredential(user.uid).then((hasCredential) => {
            if (deviceUnlockPanel) deviceUnlockPanel.hidden = !hasCredential;
          }).catch(() => {
            if (deviceUnlockPanel) deviceUnlockPanel.hidden = true;
          });
        }
        function loadScript(path) {
          return new Promise((resolve, reject) => {
            if (typeof path !== "string" || !/^js\/[a-z0-9-]+\.js(?:\?v=\d+)?$/i.test(path)) {
              reject(new Error("RUNTIME_SCRIPT_PATH_NOT_APPROVED"));
              return;
            }
            const script = document.createElement("script");
            script.src = path;
            script.async = false;
            script.onload = () => resolve();
            script.onerror = () => reject(new Error("RUNTIME_SCRIPT_LOAD_FAILED:" + path));
            (document.head || document.body).appendChild(script);
          });
        }
        function prepareStorage(session) {
          if (!root.KHLocalIsolation || typeof root.KHLocalIsolation.createStorageFacade !== "function") {
            throw new Error("LOCAL_STORAGE_ISOLATION_NOT_AVAILABLE");
          }
          return root.KHLocalIsolation.createStorageFacade(root.localStorage, {
            authorized: true,
            uid: session.uid,
            storeId: session.storeId,
            role: session.role,
            legacyOwnerUid: session.role === "manager" ? session.uid : null
          });
        }
        function renderSession(state) {
          const status = state && state.state;
          const hadActiveSession = !!activeSession;
          const ready = status === "ready" && state.session;
          if (document.body && document.body.classList && typeof document.body.classList.toggle === "function") {
            document.body.classList.toggle("kh-employee-role", !!(ready && state.session.role === "employee"));
          }
          if (ready) {
            appRoot.hidden = false;
            authRoot.hidden = true;
            if (inviteRoot) inviteRoot.hidden = state.session.role !== "manager";
            if (employeeSyncButton) employeeSyncButton.hidden = state.session.role !== "employee";
            if (managerSyncButton) managerSyncButton.hidden = state.session.role !== "manager";
            activeSession = state.session;
            offerDeviceEnrollment(state.session);
          } else {
            if (status === "idle") refreshDeviceUnlockAvailability();
            if (status === "signed-out" && deviceUnlockPanel) deviceUnlockPanel.hidden = true;
            appRoot.hidden = true;
            authRoot.hidden = false;
            if (inviteRoot) inviteRoot.hidden = true;
            if (employeeSyncButton) employeeSyncButton.hidden = true;
            if (managerSyncButton) managerSyncButton.hidden = true;
            if (status === "signed-out" || status === "stopped" || status === "access-denied" || status === "error") {
              activeSession = null;
              managerInvitationAdapter = null;
              activeStoreRuntime = null;
              activeSaveHook = null;
              if (status === "signed-out" && hadActiveSession && root.location && typeof root.location.reload === "function") {
                root.location.reload();
              }
            }
          }
          if (typeof options.onState === "function") options.onState(state);
        }
        const view = modules.createEmployeeLoginView({
          root: authRoot,
          hasInvitation: () => !!inviteContext
        });
        const firebaseBridge2 = modules.firebaseBridge.create({
          config,
          loadModules: () => modules.firebaseSdkModuleLoader.create({
            importModule: (url) => import(url)
          }).load()
        });
        composition = modules.createEmployeeAuthComposition({
          view,
          onState: renderSession,
          runtimeOptions: {
            initializeFirebase: async () => {
              firebase = await firebaseBridge2.initialize();
              return firebase;
            },
            createAuthController: ({ firebase: f, onState, onAuthorized }) => modules.createEmployeeFirebaseAuthController({
              db: f.db,
              auth: f.auth,
              authSdk: f.authSdk,
              firestoreSdk: f.firestoreSdk,
              inviteContext,
              onState,
              onAuthorized
            }),
            createScriptLoader: (loaderOptions) => {
              if (!root.KHRuntimeScriptLoader || typeof root.KHRuntimeScriptLoader.create !== "function") {
                throw new Error("AUTH_FIRST_SCRIPT_LOADER_NOT_AVAILABLE");
              }
              return root.KHRuntimeScriptLoader.create(loaderOptions);
            },
            createStoreRuntime: (runtimeOptions) => {
              activeSession = runtimeOptions.session;
              if (runtimeOptions.session.role === "manager") {
                managerInvitationAdapter = modules.createManagerInvitationAdapter({
                  db: runtimeOptions.db,
                  auth: runtimeOptions.auth,
                  firestoreSdk: runtimeOptions.sdk,
                  session: runtimeOptions.session,
                  createId: randomId
                });
              } else {
                managerInvitationAdapter = null;
              }
              activeStoreRuntime = modules.createEmployeeKappStoreRuntime(runtimeOptions);
              return activeStoreRuntime;
            },
            getKapp: () => root.KAPP,
            prepareStorage,
            loadScript,
            installEmployeeSaveHook: ({ commit }) => {
              activeSaveHook = modules.createEmployeeKappSaveHook({
                target: root,
                delayMs: 600,
                commit: async () => {
                  const result = await commit();
                  if (result && result.committed === true) setEmployeeSaveStatus("\u062A\u0645 \u062D\u0641\u0638 \u0627\u0644\u062A\u0639\u062F\u064A\u0644\u0627\u062A.");
                  return result;
                },
                onError: (error) => {
                  const message = "\u062A\u0639\u0630\u0631 \u062D\u0641\u0638 \u0627\u0644\u062A\u0639\u062F\u064A\u0644\u0627\u062A: " + String(error && (error.code || error.message) || error);
                  if (typeof options.onSaveError === "function") options.onSaveError(error);
                  else setEmployeeSaveStatus(message);
                }
              });
              return activeSaveHook;
            },
            onState: renderSession
          }
        });
        async function createInvite(email) {
          if (!activeSession || activeSession.role !== "manager" || !managerInvitationAdapter) {
            throw new Error("ACTIVE_MANAGER_SESSION_REQUIRED");
          }
          const invite = await managerInvitationAdapter.createInvite(email);
          const url = new URL(root.location.href);
          url.search = "";
          url.searchParams.set("storeId", invite.storeId);
          url.searchParams.set("inviteId", invite.inviteId);
          const result = Object.freeze({ ...invite, url: url.toString() });
          setStatus("\u0631\u0627\u0628\u0637 \u062F\u0639\u0648\u0629 \u0627\u0644\u0645\u0648\u0638\u0641: " + result.url);
          return result;
        }
        async function refreshStoreData() {
          if (!activeSession || activeSession.role !== "manager" || !activeStoreRuntime || typeof activeStoreRuntime.refreshManagerOperationalState !== "function" || typeof activeStoreRuntime.publishManagerSnapshot !== "function") {
            throw new Error("ACTIVE_MANAGER_SYNC_RUNTIME_REQUIRED");
          }
          await activeStoreRuntime.refreshManagerOperationalState();
          await activeStoreRuntime.publishManagerSnapshot();
          setStatus("\u062A\u0645 \u0627\u0633\u062A\u0644\u0627\u0645 \u062A\u063A\u064A\u064A\u0631\u0627\u062A \u0627\u0644\u0645\u0648\u0638\u0641\u064A\u0646 \u0648\u062A\u062D\u062F\u064A\u062B \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u0634\u062A\u0631\u0643\u0629.");
          return Object.freeze({ refreshed: true, storeId: activeSession.storeId });
        }
        async function refreshEmployeeData() {
          if (!activeSession || activeSession.role !== "employee" || !activeStoreRuntime || typeof activeStoreRuntime.refreshEmployeeSnapshot !== "function" || !activeSaveHook || typeof activeSaveHook.flush !== "function") {
            throw new Error("ACTIVE_EMPLOYEE_SYNC_RUNTIME_REQUIRED");
          }
          let saved;
          do {
            saved = await activeSaveHook.flush();
            if (!saved || saved.committed !== true) {
              throw saved && saved.error || new Error("EMPLOYEE_PENDING_CHANGES_NOT_SAVED");
            }
          } while (typeof activeSaveHook.pending === "function" && activeSaveHook.pending());
          await activeStoreRuntime.refreshEmployeeSnapshot();
          setEmployeeSaveStatus("\u062A\u0645 \u062A\u062D\u062F\u064A\u062B \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u0634\u062A\u0631\u0643\u0629.");
          return Object.freeze({ refreshed: true, storeId: activeSession.storeId });
        }
        async function refreshEmployees() {
          if (!activeSession || activeSession.role !== "manager" || !managerInvitationAdapter) {
            throw new Error("ACTIVE_MANAGER_SESSION_REQUIRED");
          }
          const employees = await managerInvitationAdapter.listEmployees();
          if (employeeList) {
            employeeList.replaceChildren();
            employees.forEach((employee) => {
              const row = document.createElement("div");
              const label = document.createElement("span");
              label.textContent = employee.email + (employee.active ? " \u2014 \u0646\u0634\u0637" : " \u2014 \u0645\u0639\u0637\u0651\u0644");
              row.appendChild(label);
              const button = document.createElement("button");
              button.type = "button";
              button.textContent = employee.active ? "\u062A\u0639\u0637\u064A\u0644" : "\u0625\u0639\u0627\u062F\u0629 \u062A\u0641\u0639\u064A\u0644";
              button.addEventListener("click", async () => {
                button.disabled = true;
                const nextActive = !employee.active;
                try {
                  await managerInvitationAdapter.setEmployeeActive(employee.uid, nextActive);
                  setStatus(nextActive ? "\u062A\u0645\u062A \u0625\u0639\u0627\u062F\u0629 \u062A\u0641\u0639\u064A\u0644 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0648\u0638\u0641." : "\u062A\u0645 \u062A\u0639\u0637\u064A\u0644 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0648\u0638\u0641.");
                  await refreshEmployees();
                } catch (error) {
                  setStatus((nextActive ? "\u062A\u0639\u0630\u0631\u062A \u0625\u0639\u0627\u062F\u0629 \u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u0645\u0648\u0638\u0641: " : "\u062A\u0639\u0630\u0631 \u062A\u0639\u0637\u064A\u0644 \u0627\u0644\u0645\u0648\u0638\u0641: ") + String(error && (error.code || error.message) || error));
                  button.disabled = false;
                }
              });
              row.appendChild(button);
              employeeList.appendChild(row);
            });
          }
          return employees;
        }
        if (inviteButton) inviteButton.addEventListener("click", async () => {
          inviteButton.disabled = true;
          try {
            if (!inviteEmail || !inviteEmail.value.trim()) throw new Error("EMPLOYEE_EMAIL_REQUIRED");
            const invite = await createInvite(inviteEmail.value.trim());
            setStatus("\u0627\u0646\u0633\u062E \u0631\u0627\u0628\u0637 \u0627\u0644\u062F\u0639\u0648\u0629 \u0648\u0634\u0627\u0631\u0643\u0647 \u0645\u0639 \u0627\u0644\u0645\u0648\u0638\u0641: " + invite.url);
          } catch (error) {
            setStatus("\u062A\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u0627\u0644\u062F\u0639\u0648\u0629: " + String(error && (error.code || error.message) || error));
          } finally {
            inviteButton.disabled = false;
          }
        });
        if (managerSyncButton) managerSyncButton.addEventListener("click", async () => {
          managerSyncButton.disabled = true;
          try {
            await refreshStoreData();
          } catch (error) {
            setStatus("\u062A\u0639\u0630\u0631\u062A \u0645\u0632\u0627\u0645\u0646\u0629 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u0648\u0638\u0641\u064A\u0646: " + String(error && (error.code || error.message) || error));
          } finally {
            managerSyncButton.disabled = false;
          }
        });
        if (employeeSyncButton) employeeSyncButton.addEventListener("click", async () => {
          employeeSyncButton.disabled = true;
          try {
            await refreshEmployeeData();
          } catch (error) {
            setEmployeeSaveStatus("\u062A\u0639\u0630\u0631 \u062A\u062D\u062F\u064A\u062B \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A: " + String(error && (error.code || error.message) || error));
          } finally {
            employeeSyncButton.disabled = false;
          }
        });
        if (inviteRefresh) inviteRefresh.addEventListener("click", () => {
          void refreshEmployees().catch((error) => setStatus("\u062A\u0639\u0630\u0631 \u062A\u062D\u0645\u064A\u0644 \u0627\u0644\u0645\u0648\u0638\u0641\u064A\u0646: " + String(error && (error.code || error.message) || error)));
        });
        return Object.freeze({
          start: async () => {
            if (started) throw new Error("EMPLOYEE_APP_BOOTSTRAP_ALREADY_STARTED");
            started = true;
            appRoot.hidden = true;
            authRoot.hidden = false;
            if (inviteRoot) inviteRoot.hidden = true;
            await composition.start();
            return Object.freeze({ started: true });
          },
          signOut: async () => {
            if (!composition || !composition.runtime || typeof composition.runtime.signOut !== "function") {
              throw new Error("AUTH_SIGN_OUT_UNAVAILABLE");
            }
            return composition.runtime.signOut();
          },
          stop: async () => {
            if (!started) return;
            started = false;
            await composition.stop();
            activeSession = null;
            managerInvitationAdapter = null;
            activeStoreRuntime = null;
            activeSaveHook = null;
            if (employeeSyncButton) employeeSyncButton.hidden = true;
            if (document.body && document.body.classList && typeof document.body.classList.toggle === "function") document.body.classList.toggle("kh-employee-role", false);
            appRoot.hidden = true;
            authRoot.hidden = false;
            if (inviteRoot) inviteRoot.hidden = true;
          },
          createInvite,
          refreshEmployees,
          refreshStoreData,
          refreshEmployeeData,
          status: () => Object.freeze({
            started,
            role: activeSession && activeSession.role || null,
            storeId: activeSession && activeSession.storeId || null
          })
        });
      }
      module.exports = { createEmployeeAppBootstrap: createEmployeeAppBootstrap2 };
    }
  });

  // js/employee-auth-shell.js
  var require_employee_auth_shell = __commonJS({
    "js/employee-auth-shell.js"(exports, module) {
      "use strict";
      function createEmployeeAuthShell2(options) {
        options = options || {};
        const runtime = options.runtime;
        const view = options.view;
        if (!runtime || !view) throw new TypeError("runtime and view adapters are required");
        for (const name of ["start", "signIn", "createEmployeeAccount", "createManagerAccount", "resetPassword", "resendVerification", "refreshVerification", "signOut"]) {
          if (typeof runtime[name] !== "function") throw new TypeError("runtime." + name + " is required");
        }
        for (const name of ["render", "readCredentials", "setBusy", "setMode", "hasInvitation"]) {
          if (typeof view[name] !== "function") throw new TypeError("view." + name + " is required");
        }
        let mode = "sign-in";
        let busy = false;
        const messages = {
          "idle": "\u0623\u062F\u062E\u0644 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062F\u062E\u0648\u0644 \u0644\u0644\u0645\u062A\u0627\u0628\u0639\u0629.",
          "waiting-auth": "\u062C\u0627\u0631\u064D \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u062D\u0627\u0644\u0629 \u0627\u0644\u062D\u0633\u0627\u0628\u2026",
          "signing-in": "\u062C\u0627\u0631\u064D \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644\u2026",
          "checking-email": "\u062C\u0627\u0631\u064D \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A\u2026",
          "email-unverified": "\u064A\u0631\u062C\u0649 \u062A\u0623\u0643\u064A\u062F \u0628\u0631\u064A\u062F\u0643 \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A\u060C \u062B\u0645 \u0627\u0636\u063A\u0637 \xAB\u062A\u062D\u0642\u0642 \u0645\u062C\u062F\u062F\u0627\u064B\xBB.",
          "verification-sent": "\u0623\u0631\u0633\u0644\u0646\u0627 \u0631\u0633\u0627\u0644\u0629 \u062A\u062D\u0642\u0642 \u0625\u0644\u0649 \u0628\u0631\u064A\u062F\u0643 \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A.",
          "password-reset-sent": "\u0623\u0631\u0633\u0644\u0646\u0627 \u0631\u0627\u0628\u0637 \u0625\u0639\u0627\u062F\u0629 \u062A\u0639\u064A\u064A\u0646 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u0625\u0644\u0649 \u0628\u0631\u064A\u062F\u0643 \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0625\u0630\u0627 \u0643\u0627\u0646 \u0645\u0633\u062C\u0644\u0627\u064B.",
          "checking-membership": "\u062C\u0627\u0631\u064D \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0639\u0636\u0648\u064A\u0629 \u0645\u062A\u062C\u0631 \u062E\u0634\u0641\u0629\u2026",
          "accepting-invitation": "\u062C\u0627\u0631\u064D \u0642\u0628\u0648\u0644 \u062F\u0639\u0648\u0629 \u0627\u0644\u0645\u0648\u0638\u0641\u2026",
          "store-id-required": "\u0644\u0645 \u0646\u0639\u062B\u0631 \u0639\u0644\u0649 \u0645\u062A\u062C\u0631 \u0645\u0631\u062A\u0628\u0637 \u0628\u0647\u0630\u0627 \u0627\u0644\u062D\u0633\u0627\u0628.",
          "access-denied": "\u0644\u0627 \u062A\u0648\u062C\u062F \u0639\u0636\u0648\u064A\u0629 \u0646\u0634\u0637\u0629 \u062A\u0633\u0645\u062D \u0628\u0627\u0644\u062F\u062E\u0648\u0644.",
          "ready": "\u062A\u0645 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u062D\u0633\u0627\u0628 \u0648\u0627\u0644\u0639\u0636\u0648\u064A\u0629.",
          "signed-out": "\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062E\u0631\u0648\u062C.",
          "creating-employee-account": "\u062C\u0627\u0631\u064D \u0625\u0646\u0634\u0627\u0621 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0648\u0638\u0641\u2026",
          "creating-manager-account": "\u062C\u0627\u0631\u064D \u0625\u0646\u0634\u0627\u0621 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u062F\u064A\u0631\u2026",
          "error": "\u062A\u0639\u0630\u0631 \u0625\u0643\u0645\u0627\u0644 \u0627\u0644\u0639\u0645\u0644\u064A\u0629. \u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0648\u062D\u0627\u0648\u0644 \u0645\u062C\u062F\u062F\u0627\u064B.",
          "stopped": "\u062A\u0645 \u0625\u064A\u0642\u0627\u0641 \u0627\u0644\u062C\u0644\u0633\u0629."
        };
        function errorMessage(error) {
          const code = String(error || "").toLowerCase();
          if (code.includes("permission-denied")) return "\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644\u060C \u0644\u0643\u0646 \u0642\u0648\u0627\u0639\u062F \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u062A\u0645\u0646\u0639 \u0627\u0644\u0648\u0635\u0648\u0644 \u0625\u0644\u0649 \u0633\u062C\u0644 \u0627\u0644\u0645\u062A\u062C\u0631. \u064A\u0644\u0632\u0645 \u0625\u0639\u062F\u0627\u062F \u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0627\u0644\u062A\u0648\u0627\u0641\u0642 \u0642\u0628\u0644 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629.";
          if (code.includes("auth/invalid-credential") || code.includes("auth/wrong-password") || code.includes("auth/user-not-found")) return "\u0628\u064A\u0627\u0646\u0627\u062A \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629. \u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0628\u0631\u064A\u062F \u0648\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631.";
          if (code.includes("auth/too-many-requests")) return "\u062A\u0645 \u0625\u064A\u0642\u0627\u0641 \u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0627\u0644\u062F\u062E\u0648\u0644 \u0645\u0624\u0642\u062A\u0627\u064B \u0644\u0643\u062B\u0631\u0629 \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0627\u062A. \u062D\u0627\u0648\u0644 \u0644\u0627\u062D\u0642\u0627\u064B.";
          if (code.includes("auth/network-request-failed") || code.includes("unavailable")) return "\u062A\u0639\u0630\u0631 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u062E\u062F\u0645\u0629 \u0627\u0644\u062F\u062E\u0648\u0644 \u0623\u0648 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A. \u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0625\u0646\u062A\u0631\u0646\u062A \u0648\u062D\u0627\u0648\u0644 \u0645\u062C\u062F\u062F\u0627\u064B.";
          if (code && code !== "error") return "\u062A\u0641\u0627\u0635\u064A\u0644 \u0627\u0644\u062E\u0637\u0623 \u0645\u0646 \u0627\u0644\u0646\u0638\u0627\u0645: " + code.slice(0, 180);
          return messages.error;
        }
        function render(state) {
          const status = state && (state.state || state.status) || "idle";
          view.render({
            status,
            message: status === "error" ? errorMessage(state && state.error) : messages[status] || state && state.error || "\u062D\u062F\u062B \u062E\u0637\u0623 \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639.",
            role: state && state.session && state.session.role || null,
            canResend: status === "email-unverified" || status === "verification-sent",
            canRefresh: status === "email-unverified" || status === "verification-sent",
            canSignOut: !!(state && state.uid),
            mode,
            busy
          });
        }
        async function run(action) {
          if (busy) return;
          busy = true;
          view.setBusy(true);
          try {
            await action();
          } catch (error) {
            render({ state: "error", error: error && (error.code || error.message) });
          } finally {
            busy = false;
            view.setBusy(false);
          }
        }
        async function start() {
          render({ state: "waiting-auth" });
          await runtime.start();
        }
        function resetPassword() {
          const credentials = view.readCredentials();
          return run(() => runtime.resetPassword(credentials.email));
        }
        function submit() {
          const credentials = view.readCredentials();
          return run(() => mode === "create" ? runtime.createEmployeeAccount(credentials.email, credentials.password) : mode === "manager-create" ? runtime.createManagerAccount(credentials.email, credentials.password) : runtime.signIn(credentials.email, credentials.password));
        }
        function setMode(next) {
          if (next !== "sign-in" && next !== "create" && next !== "manager-create") throw new Error("INVALID_AUTH_MODE");
          if (next === "create" && !view.hasInvitation()) throw new Error("VALID_EMPLOYEE_INVITATION_REQUIRED");
          if (next === "manager-create" && view.hasInvitation()) throw new Error("MANAGER_SETUP_NOT_AVAILABLE_FROM_EMPLOYEE_INVITATION");
          mode = next;
          view.setMode(mode);
          render({ state: "idle" });
        }
        return Object.freeze({
          start,
          submit,
          handleState: (state) => render(state),
          setMode,
          resend: () => run(() => runtime.resendVerification()),
          resetPassword,
          refresh: () => run(() => runtime.refreshVerification()),
          signOut: () => run(() => runtime.signOut()),
          status: () => Object.freeze({ mode, busy })
        });
      }
      module.exports = { createEmployeeAuthShell: createEmployeeAuthShell2 };
    }
  });

  // js/employee-auth-composition.js
  var require_employee_auth_composition = __commonJS({
    "js/employee-auth-composition.js"(exports, module) {
      "use strict";
      var { createEmployeeBrowserRuntime: createEmployeeBrowserRuntime2 } = require_employee_browser_runtime();
      var { createEmployeeAuthShell: createEmployeeAuthShell2 } = require_employee_auth_shell();
      function createEmployeeAuthComposition2(options) {
        options = options || {};
        if (!options.runtimeOptions || typeof options.runtimeOptions !== "object") {
          throw new TypeError("runtimeOptions is required");
        }
        if (!options.view || typeof options.view !== "object") {
          throw new TypeError("view is required");
        }
        let shell = null;
        const runtime = createEmployeeBrowserRuntime2({
          ...options.runtimeOptions,
          onState: (state) => {
            if (shell) shell.handleState(state);
            if (typeof options.onState === "function") options.onState(state);
          }
        });
        shell = createEmployeeAuthShell2({ runtime, view: options.view });
        if (typeof options.view.bind === "function") options.view.bind(shell);
        return Object.freeze({
          runtime,
          shell,
          start: () => shell.start(),
          stop: () => runtime.stop()
        });
      }
      module.exports = { createEmployeeAuthComposition: createEmployeeAuthComposition2 };
    }
  });

  // js/employee-login-view.js
  var require_employee_login_view = __commonJS({
    "js/employee-login-view.js"(exports, module) {
      "use strict";
      function createEmployeeLoginView2(options) {
        options = options || {};
        const root = options.root;
        if (!root || typeof root.querySelector !== "function") {
          throw new TypeError("root.querySelector is required");
        }
        const hasInvitation = typeof options.hasInvitation === "function" ? options.hasInvitation : () => false;
        const selectors = {
          form: "[data-auth-form]",
          email: "[data-auth-email]",
          password: "[data-auth-password]",
          message: "[data-auth-message]",
          status: "[data-auth-status]",
          signInMode: '[data-auth-mode="sign-in"]',
          createMode: '[data-auth-mode="create"]',
          managerCreateMode: '[data-auth-mode="manager-create"]',
          submit: "[data-auth-submit]",
          resend: "[data-auth-resend]",
          resetPassword: "[data-auth-reset-password]",
          refresh: "[data-auth-refresh]",
          signOut: "[data-auth-sign-out]",
          busy: "[data-auth-busy]"
        };
        const nodes = {};
        for (const [name, selector] of Object.entries(selectors)) {
          nodes[name] = root.querySelector(selector);
          if (!nodes[name]) throw new TypeError("Missing employee auth view element: " + selector);
        }
        let shell = null;
        function readCredentials() {
          return {
            email: String(nodes.email.value || "").trim(),
            password: String(nodes.password.value || "")
          };
        }
        function setBusy(value) {
          for (const name of ["submit", "signInMode", "createMode", "managerCreateMode", "resend", "resetPassword", "refresh", "signOut"]) {
            nodes[name].disabled = !!value;
          }
          nodes.busy.hidden = !value;
        }
        function setMode(mode) {
          const creating = mode === "create";
          const creatingManager = mode === "manager-create";
          nodes.submit.textContent = creating ? "\u0625\u0646\u0634\u0627\u0621 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0648\u0638\u0641" : creatingManager ? "\u0625\u0646\u0634\u0627\u0621 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u062F\u064A\u0631" : "\u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644";
          nodes.signInMode.setAttribute("aria-pressed", String(!creating && !creatingManager));
          nodes.createMode.setAttribute("aria-pressed", String(creating));
          nodes.managerCreateMode.setAttribute("aria-pressed", String(creatingManager));
          nodes.createMode.hidden = !hasInvitation();
          nodes.managerCreateMode.hidden = hasInvitation();
        }
        function render(state) {
          state = state || {};
          nodes.message.textContent = String(state.message || "");
          nodes.status.textContent = String(state.status || "");
          nodes.status.setAttribute("data-state", String(state.status || "idle"));
          nodes.resend.hidden = !state.canResend;
          nodes.refresh.hidden = !state.canRefresh;
          nodes.signOut.hidden = !state.canSignOut;
          nodes.createMode.hidden = !hasInvitation();
          nodes.managerCreateMode.hidden = hasInvitation();
          if (state.role) nodes.status.setAttribute("data-role", String(state.role));
          else nodes.status.removeAttribute("data-role");
          setMode(state.mode || "sign-in");
        }
        function bind(controller) {
          if (!controller) throw new TypeError("auth controller is required");
          shell = controller;
          nodes.form.addEventListener("submit", (event) => {
            if (event && typeof event.preventDefault === "function") event.preventDefault();
            void shell.submit();
          });
          nodes.signInMode.addEventListener("click", () => shell.setMode("sign-in"));
          nodes.createMode.addEventListener("click", () => {
            if (hasInvitation()) shell.setMode("create");
          });
          nodes.managerCreateMode.addEventListener("click", () => {
            if (!hasInvitation()) shell.setMode("manager-create");
          });
          nodes.resend.addEventListener("click", () => {
            void shell.resend();
          });
          nodes.resetPassword.addEventListener("click", () => {
            void shell.resetPassword();
          });
          nodes.refresh.addEventListener("click", () => {
            void shell.refresh();
          });
          nodes.signOut.addEventListener("click", () => {
            void shell.signOut();
          });
          setMode("sign-in");
          return controller;
        }
        setMode("sign-in");
        return Object.freeze({ render, readCredentials, setBusy, setMode, hasInvitation, bind });
      }
      module.exports = { createEmployeeLoginView: createEmployeeLoginView2 };
    }
  });

  // js/employee-device-unlock.js
  var require_employee_device_unlock = __commonJS({
    "js/employee-device-unlock.js"(exports, module) {
      "use strict";
      function createEmployeeDeviceUnlock2(options) {
        options = options || {};
        const root = options.root || (typeof window !== "undefined" ? window : globalThis);
        const indexedDB = options.indexedDB || root.indexedDB;
        const credentials = options.credentials || root.navigator && root.navigator.credentials;
        const crypto = options.crypto || root.crypto;
        const databaseName = options.databaseName || "khushfa-device-unlock-v1";
        const storeName = "credentials";
        function supported() {
          return !!(root.isSecureContext && credentials && typeof credentials.create === "function" && typeof credentials.get === "function" && indexedDB && crypto && crypto.subtle && crypto.getRandomValues && root.PublicKeyCredential);
        }
        function bytes(length) {
          const value = new Uint8Array(length);
          crypto.getRandomValues(value);
          return value;
        }
        function base64url(value) {
          let binary = "";
          new Uint8Array(value).forEach((byte) => {
            binary += String.fromCharCode(byte);
          });
          return root.btoa(binary).split("+").join("-").split("/").join("_").replace(/=+$/g, "");
        }
        function fromBase64url(value) {
          const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
          const binary = root.atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
          return Uint8Array.from(binary, (char) => char.charCodeAt(0));
        }
        function openDb() {
          return new Promise((resolve, reject) => {
            const request = indexedDB.open(databaseName, 1);
            request.onupgradeneeded = () => {
              const db = request.result;
              if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error || new Error("DEVICE_UNLOCK_DB_OPEN_FAILED"));
          });
        }
        async function transact(mode, operation) {
          const db = await openDb();
          try {
            return await new Promise((resolve, reject) => {
              const tx = db.transaction(storeName, mode);
              const store = tx.objectStore(storeName);
              let request;
              try {
                request = operation(store);
              } catch (error) {
                reject(error);
                return;
              }
              tx.oncomplete = () => resolve(request && request.result);
              tx.onerror = () => reject(tx.error || new Error("DEVICE_UNLOCK_DB_TRANSACTION_FAILED"));
              tx.onabort = () => reject(tx.error || new Error("DEVICE_UNLOCK_DB_TRANSACTION_ABORTED"));
            });
          } finally {
            db.close();
          }
        }
        async function get(uid) {
          if (typeof uid !== "string" || !uid.trim()) throw new Error("AUTH_UID_REQUIRED");
          return transact("readonly", (store) => store.get(uid));
        }
        async function save(uid, record) {
          return transact("readwrite", (store) => store.put(record, uid));
        }
        async function remove(uid) {
          if (typeof uid !== "string" || !uid.trim()) throw new Error("AUTH_UID_REQUIRED");
          return transact("readwrite", (store) => store.delete(uid));
        }
        function decodeCbor(input, start) {
          const data = input instanceof Uint8Array ? input : new Uint8Array(input);
          let offset = start || 0;
          function readLength(additional) {
            if (additional < 24) return additional;
            if (additional === 24) return data[offset++];
            if (additional === 25) {
              const n = data[offset] * 256 + data[offset + 1];
              offset += 2;
              return n;
            }
            if (additional === 26) {
              const n = data[offset] * 16777216 + (data[offset + 1] << 16) + (data[offset + 2] << 8) + data[offset + 3];
              offset += 4;
              return n;
            }
            throw new Error("DEVICE_UNLOCK_CBOR_LENGTH_UNSUPPORTED");
          }
          function item() {
            const initial = data[offset++];
            if (initial === void 0) throw new Error("DEVICE_UNLOCK_CBOR_TRUNCATED");
            const major = initial >> 5, additional = initial & 31;
            if (major === 7) {
              if (additional === 20) return false;
              if (additional === 21) return true;
              if (additional === 22) return null;
              throw new Error("DEVICE_UNLOCK_CBOR_SIMPLE_UNSUPPORTED");
            }
            const length = readLength(additional);
            if (major === 0) return length;
            if (major === 1) return -1 - length;
            if (major === 2) {
              const value2 = data.slice(offset, offset + length);
              offset += length;
              return value2;
            }
            if (major === 3) {
              const value2 = new TextDecoder().decode(data.slice(offset, offset + length));
              offset += length;
              return value2;
            }
            if (major === 4) {
              const values = [];
              for (let i = 0; i < length; i++) values.push(item());
              return values;
            }
            if (major === 5) {
              const map = /* @__PURE__ */ new Map();
              for (let i = 0; i < length; i++) map.set(item(), item());
              return map;
            }
            if (major === 6) return item();
            throw new Error("DEVICE_UNLOCK_CBOR_TYPE_UNSUPPORTED");
          }
          const value = item();
          return { value, offset };
        }
        function parseClientData(buffer, expectedChallenge, expectedType) {
          let data;
          try {
            data = JSON.parse(new TextDecoder().decode(buffer));
          } catch (_) {
            throw new Error("DEVICE_UNLOCK_CLIENT_DATA_INVALID");
          }
          if (data.type !== expectedType || data.challenge !== expectedChallenge || data.origin !== root.location.origin) throw new Error("DEVICE_UNLOCK_ORIGIN_OR_CHALLENGE_MISMATCH");
          return data;
        }
        function verifyRpId(authData) {
          if (authData.length < 37) throw new Error("DEVICE_UNLOCK_AUTH_DATA_INVALID");
          const flags = authData[32];
          if ((flags & 1) === 0 || (flags & 4) === 0) {
            throw new Error("DEVICE_USER_VERIFICATION_REQUIRED");
          }
          return crypto.subtle.digest("SHA-256", new TextEncoder().encode(root.location.hostname)).then((hash) => {
            const expected = new Uint8Array(hash);
            for (let i = 0; i < 32; i++) if (authData[i] !== expected[i]) {
              throw new Error("DEVICE_UNLOCK_RP_ID_MISMATCH");
            }
          });
        }
        function publicKeyFromAttestation(attestationObject) {
          const decoded = decodeCbor(new Uint8Array(attestationObject)).value;
          const authData = decoded && decoded.get("authData");
          if (!(authData instanceof Uint8Array) || authData.length < 55) {
            throw new Error("DEVICE_UNLOCK_ATTESTATION_INVALID");
          }
          const flags = authData[32];
          if ((flags & 64) === 0) throw new Error("DEVICE_UNLOCK_CREDENTIAL_DATA_MISSING");
          let offset = 37 + 16;
          const idLength = authData[offset] * 256 + authData[offset + 1];
          offset += 2;
          const credentialId = authData.slice(offset, offset + idLength);
          offset += idLength;
          const cose = decodeCbor(authData, offset).value;
          if (!(cose instanceof Map) || cose.get(1) !== 2 || cose.get(3) !== -7 || cose.get(-1) !== 1 || !(cose.get(-2) instanceof Uint8Array) || !(cose.get(-3) instanceof Uint8Array)) {
            throw new Error("DEVICE_UNLOCK_UNSUPPORTED_PUBLIC_KEY");
          }
          return { authData, credentialId, x: base64url(cose.get(-2)), y: base64url(cose.get(-3)) };
        }
        function derToP1363(signature) {
          const der = new Uint8Array(signature);
          if (der.length < 8 || der[0] !== 48) throw new Error("DEVICE_UNLOCK_SIGNATURE_FORMAT_INVALID");
          let offset = 2;
          if (der[offset++] !== 2) throw new Error("DEVICE_UNLOCK_SIGNATURE_FORMAT_INVALID");
          const rLength = der[offset++];
          let r = der.slice(offset, offset + rLength);
          offset += rLength;
          if (der[offset++] !== 2) throw new Error("DEVICE_UNLOCK_SIGNATURE_FORMAT_INVALID");
          const sLength = der[offset++];
          let s = der.slice(offset, offset + sLength);
          while (r.length > 32 && r[0] === 0) r = r.slice(1);
          while (s.length > 32 && s[0] === 0) s = s.slice(1);
          if (r.length > 32 || s.length > 32) throw new Error("DEVICE_UNLOCK_SIGNATURE_FORMAT_INVALID");
          const raw = new Uint8Array(64);
          raw.set(r, 32 - r.length);
          raw.set(s, 64 - s.length);
          return raw;
        }
        async function enroll(uid) {
          let stage = "support-check";
          try {
            if (!supported()) throw new Error("DEVICE_BIOMETRIC_NOT_SUPPORTED");
            if (typeof uid !== "string" || !uid.trim()) throw new Error("AUTH_UID_REQUIRED");
            stage = "prepare-challenge";
            const challenge = bytes(32);
            stage = "prepare-user-id";
            const userId = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uid));
            stage = "webauthn-create";
            const credential = await credentials.create({ publicKey: {
              challenge,
              rp: { name: "KHUSHFA TEXTILE", id: root.location.hostname },
              user: { id: userId, name: "khushfa-user", displayName: "KHUSHFA account" },
              pubKeyCredParams: [{ type: "public-key", alg: -7 }],
              authenticatorSelection: {
                authenticatorAttachment: "platform",
                residentKey: "discouraged",
                requireResidentKey: false,
                userVerification: "required"
              },
              timeout: 6e4,
              attestation: "none"
            } });
            stage = "validate-credential";
            if (!credential || !credential.rawId || !credential.response || !credential.response.clientDataJSON || !credential.response.attestationObject) {
              throw new Error("DEVICE_UNLOCK_REGISTRATION_INVALID");
            }
            stage = "validate-client-data";
            parseClientData(credential.response.clientDataJSON, base64url(challenge), "webauthn.create");
            stage = "parse-attestation";
            const key = publicKeyFromAttestation(credential.response.attestationObject);
            if (base64url(key.credentialId) !== base64url(credential.rawId)) {
              throw new Error("DEVICE_UNLOCK_CREDENTIAL_MISMATCH");
            }
            stage = "verify-authenticator";
            await verifyRpId(key.authData);
            stage = "save-device-record";
            await save(uid, {
              credentialId: base64url(credential.rawId),
              publicKey: { x: key.x, y: key.y }
            });
            return Object.freeze({ enrolled: true });
          } catch (error) {
            const detail = error && (error.name ? error.name + ": " : "") + (error.message || String(error));
            throw new Error("DEVICE_ENROLL_STAGE_" + stage + ": " + detail);
          }
        }
        async function unlock(uid) {
          if (!supported()) throw new Error("DEVICE_BIOMETRIC_NOT_SUPPORTED");
          const record = await get(uid);
          if (!record || !record.credentialId || !record.publicKey) {
            throw new Error("DEVICE_BIOMETRIC_NOT_ENROLLED");
          }
          const challenge = bytes(32);
          const credential = await credentials.get({ publicKey: {
            challenge,
            rpId: root.location.hostname,
            allowCredentials: [{ type: "public-key", id: fromBase64url(record.credentialId) }],
            userVerification: "required",
            timeout: 6e4
          } });
          if (!credential || !credential.rawId || base64url(credential.rawId) !== record.credentialId) {
            throw new Error("DEVICE_UNLOCK_CREDENTIAL_MISMATCH");
          }
          const response = credential.response;
          if (!response || !response.clientDataJSON || !response.authenticatorData || !response.signature) {
            throw new Error("DEVICE_UNLOCK_ASSERTION_INVALID");
          }
          parseClientData(response.clientDataJSON, base64url(challenge), "webauthn.get");
          const authData = new Uint8Array(response.authenticatorData);
          await verifyRpId(authData);
          const clientHash = new Uint8Array(await crypto.subtle.digest("SHA-256", response.clientDataJSON));
          const signedData = new Uint8Array(authData.length + clientHash.length);
          signedData.set(authData, 0);
          signedData.set(clientHash, authData.length);
          const key = await crypto.subtle.importKey("jwk", {
            kty: "EC",
            crv: "P-256",
            x: record.publicKey.x,
            y: record.publicKey.y,
            ext: true
          }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
          const valid = await crypto.subtle.verify(
            { name: "ECDSA", hash: "SHA-256" },
            key,
            derToP1363(response.signature),
            signedData
          );
          if (!valid) throw new Error("DEVICE_UNLOCK_SIGNATURE_INVALID");
          return Object.freeze({ unlocked: true });
        }
        return Object.freeze({
          supported,
          hasCredential: async (uid) => !!await get(uid),
          enroll,
          unlock,
          remove
        });
      }
      if (typeof module !== "undefined" && module.exports) module.exports = { createEmployeeDeviceUnlock: createEmployeeDeviceUnlock2 };
    }
  });

  // js/employee-kapp-runtime-compatibility.js
  var require_employee_kapp_runtime_compatibility = __commonJS({
    "js/employee-kapp-runtime-compatibility.js"(exports, module) {
      "use strict";
      var KAPP_COLLECTIONS = Object.freeze([
        "jobs",
        "fabs",
        "cats",
        "whs",
        "whf",
        "inv",
        "invg",
        "stk",
        "stkg",
        "mov",
        "sal",
        "pur"
      ]);
      var LEGACY_TO_EMPLOYEE_VIEW = Object.freeze({
        jobs: "jobs",
        fabs: "fabs",
        cats: "cats",
        whs: "whs",
        whf: "whf",
        inv: "inv",
        invg: "invg",
        stk: "inventory",
        stkg: "stkg",
        mov: "movements",
        sal: "sales"
      });
      var EMPLOYEE_VIEW_COLLECTIONS = Object.freeze([
        ...Object.values(LEGACY_TO_EMPLOYEE_VIEW),
        "customerAccounts"
      ]);
      function inspectKappSnapshot2(snapshot) {
        if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
          throw new Error("KAPP_SNAPSHOT_REQUIRED");
        }
        const missingSnapshotCollections = KAPP_COLLECTIONS.filter((name) => {
          if (name === "jobs") return !snapshot.jobs || typeof snapshot.jobs !== "object" || Array.isArray(snapshot.jobs);
          return !Array.isArray(snapshot[name]);
        });
        const unsupportedOperationalCollections = KAPP_COLLECTIONS.filter(
          (name) => name !== "pur" && !Object.prototype.hasOwnProperty.call(LEGACY_TO_EMPLOYEE_VIEW, name)
        );
        return Object.freeze({
          compatibleSnapshotShape: missingSnapshotCollections.length === 0,
          missingSnapshotCollections: Object.freeze(missingSnapshotCollections),
          supportedLegacyCollections: Object.freeze(Object.keys(LEGACY_TO_EMPLOYEE_VIEW)),
          unsupportedOperationalCollections: Object.freeze(unsupportedOperationalCollections),
          managerOnlyCollections: Object.freeze(["pur"]),
          employeeViewCollections: EMPLOYEE_VIEW_COLLECTIONS
        });
      }
      function assertCompleteEmployeeRuntimeCoverage2(snapshot) {
        const report = inspectKappSnapshot2(snapshot);
        if (!report.compatibleSnapshotShape) throw new Error("KAPP_SNAPSHOT_INCOMPLETE");
        if (report.unsupportedOperationalCollections.length) {
          throw new Error("EMPLOYEE_RUNTIME_COLLECTION_COVERAGE_INCOMPLETE:" + report.unsupportedOperationalCollections.join(","));
        }
        return report;
      }
      module.exports = {
        KAPP_COLLECTIONS,
        EMPLOYEE_VIEW_COLLECTIONS,
        LEGACY_TO_EMPLOYEE_VIEW,
        inspectKappSnapshot: inspectKappSnapshot2,
        assertCompleteEmployeeRuntimeCoverage: assertCompleteEmployeeRuntimeCoverage2
      };
    }
  });

  // js/employee-browser-entry.js
  var firebaseBridge = require_firebase_singleton_bridge();
  var firebaseSdkModuleLoader = require_firebase_sdk_module_loader();
  var {
    createEmployeeFirebaseAuthController,
    createManagerInvitationAdapter
  } = require_employee_auth_firebase_adapter();
  var { createEmployeeStoreSync } = require_employee_store_sync_factory();
  var { createEmployeeKappRuntimeAdapter } = require_employee_kapp_runtime_adapter();
  var { createEmployeeKappStoreRuntime } = require_employee_kapp_store_runtime();
  var { createEmployeeBrowserRuntime } = require_employee_browser_runtime();
  var { createEmployeeKappSaveHook } = require_employee_kapp_save_hook();
  var { createEmployeeAppBootstrap } = require_employee_app_bootstrap();
  var { createEmployeeAuthShell } = require_employee_auth_shell();
  var { createEmployeeAuthComposition } = require_employee_auth_composition();
  var { createEmployeeLoginView } = require_employee_login_view();
  var { createEmployeeDeviceUnlock } = require_employee_device_unlock();
  var { createEmployeeKappRemotePayload } = require_employee_kapp_remote_payload();
  var {
    inspectKappSnapshot,
    assertCompleteEmployeeRuntimeCoverage
  } = require_employee_kapp_runtime_compatibility();
  (function expose(root) {
    root.KHEmployeeBrowserModules = Object.freeze({
      firebaseBridge,
      firebaseSdkModuleLoader,
      createEmployeeFirebaseAuthController,
      createManagerInvitationAdapter,
      createEmployeeStoreSync,
      createEmployeeKappRuntimeAdapter,
      createEmployeeKappStoreRuntime,
      createEmployeeBrowserRuntime,
      createEmployeeKappSaveHook,
      createEmployeeAppBootstrap,
      createEmployeeAuthShell,
      createEmployeeAuthComposition,
      createEmployeeLoginView,
      createEmployeeDeviceUnlock,
      createEmployeeKappRemotePayload,
      inspectKappSnapshot,
      assertCompleteEmployeeRuntimeCoverage
    });
  })(typeof window !== "undefined" ? window : globalThis);
})();
