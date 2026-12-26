'use strict';

/*
 * Browser integration boundary for the auth-first KHUSHFA app.
 * It remains inert until start() is explicitly called by the page.
 */
function createEmployeeAppBootstrap(options) {
  options = options || {};
  const root = options.root || (typeof window !== 'undefined' ? window : null);
  const document = options.document || (root && root.document);
  const modules = options.modules || (root && root.KHEmployeeBrowserModules);
  const config = options.firebaseConfig;
  if (!root || !document || !modules || !config) {
    throw new TypeError('browser root, document, employee modules and Firebase config are required');
  }
  for (const name of ['createEmployeeAuthComposition','createEmployeeLoginView',
    'createEmployeeFirebaseAuthController','createEmployeeDeviceUnlock','createEmployeeKappStoreRuntime',
    'createManagerInvitationAdapter','createEmployeeKappSaveHook']) {
    if (typeof modules[name] !== 'function') throw new TypeError('employee module missing: ' + name);
  }
  const authRoot = options.authRoot || document.getElementById('employeeAuth');
  const appRoot = options.appRoot || document.getElementById('khushfaApp');
  if (!authRoot || !appRoot) throw new Error('EMPLOYEE_AUTH_OR_APP_ROOT_MISSING');
  const inviteRoot = options.inviteRoot || document.getElementById('employeeManagerTools');
  const inviteEmail = inviteRoot && inviteRoot.querySelector('[data-invite-email]');
  const inviteResult = inviteRoot && inviteRoot.querySelector('[data-invite-result]');
  const employeeList = inviteRoot && inviteRoot.querySelector('[data-employee-list]');
  const inviteButton = inviteRoot && inviteRoot.querySelector('[data-invite-create]');
  const inviteRefresh = inviteRoot && inviteRoot.querySelector('[data-employee-refresh]');
  const managerSyncButton = inviteRoot && inviteRoot.querySelector('[data-manager-sync]');
  const employeeSyncButton = document.getElementById('employeeSyncButton');
  const inviteContext = options.inviteContext || (function() {
    const params = new URLSearchParams((root.location && root.location.search) || '');
    const storeId = params.get('storeId');
    const inviteId = params.get('inviteId');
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
    if (inviteResult) inviteResult.textContent = String(message || '');
  }
  function setEmployeeSaveStatus(message) {
    const node = document.getElementById('employeeSaveStatus');
    if (node) { node.hidden = false; node.textContent = String(message || ''); }
    else if (typeof root.alert === 'function') root.alert(String(message || 'تعذر حفظ التعديلات.'));
  }
  function randomId() {
    if (root.crypto && typeof root.crypto.randomUUID === 'function') return root.crypto.randomUUID();
    if (!root.crypto || typeof root.crypto.getRandomValues !== 'function') {
      throw new Error('SECURE_RANDOM_ID_UNAVAILABLE');
    }
    const bytes = new Uint8Array(16);
    root.crypto.getRandomValues(bytes);
    return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  }
  function ensureDeviceUnlockPanel() {
    if (deviceUnlockPanel) return;
    const card = authRoot.querySelector('.auth-card') || authRoot;
    const form = authRoot.querySelector('[data-auth-form]');
    deviceUnlockPanel = document.createElement('div');
    deviceUnlockPanel.className = 'kh-device-unlock-panel';
    deviceUnlockPanel.hidden = true;
    deviceUnlockStatus = document.createElement('p');
    deviceUnlockStatus.setAttribute('role', 'status');
    deviceUnlockStatus.setAttribute('aria-live', 'polite');
    deviceUnlockStatus.hidden = true;
    deviceUnlockButton = document.createElement('button');
    deviceUnlockButton.type = 'button';
    deviceUnlockButton.className = 'kh-device-unlock-button';
    deviceUnlockButton.setAttribute('aria-label', 'التحقق بالبصمة');
    deviceUnlockButton.setAttribute('title', 'التحقق بالبصمة');
    const fingerprintIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    fingerprintIcon.setAttribute('viewBox', '0 0 48 48');
    fingerprintIcon.setAttribute('aria-hidden', 'true');
    fingerprintIcon.setAttribute('focusable', 'false');
    fingerprintIcon.classList.add('kh-device-fingerprint-icon');
    const paths = [
      'M24 5.5c-9.1 0-16.5 7.4-16.5 16.5',
      'M24 11c-6.1 0-11 4.9-11 11',
      'M24 16.5a5.5 5.5 0 0 0-5.5 5.5',
      'M24 5.5c9.1 0 16.5 7.4 16.5 16.5',
      'M24 11c6.1 0 11 4.9 11 11',
      'M24 22v4.5c0 6.5-1.1 11.1-3.4 15',
      'M18.5 25c0 6.1-1.1 10.3-3.2 13.6',
      'M29.5 25c0 5.3.7 9.2 2.5 12.5',
      'M35 25c0 3.7.5 6.6 1.6 9',
      'M13 27c-.2 2.8-.8 5.2-1.8 7.4'
    ];
    paths.forEach(d => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      fingerprintIcon.appendChild(path);
    });
    deviceUnlockButton.appendChild(fingerprintIcon);
    deviceUnlockButton.addEventListener('click', async () => {
      const user = firebase && firebase.auth && firebase.auth.currentUser;
      if (!user || !user.uid) {
        deviceUnlockStatus.textContent = 'انتهت الجلسة. سجّل الدخول بالبريد وكلمة المرور.';
        deviceUnlockStatus.hidden = false;
        return;
      }
      deviceUnlockButton.disabled = true;
      deviceUnlockStatus.hidden = true;
      try {
        await deviceUnlock.unlock(user.uid);
        await composition.runtime.unlockPersistedSession();
      } catch (error) {
        deviceUnlockStatus.textContent = 'تعذر التحقق بالبصمة. استخدم البريد وكلمة المرور. ' +
          String(error && (error.code || error.message) || error);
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
    const brand = document.querySelector('main .brand');
    if (!brand) return;
    deviceUnlock.hasCredential(session.uid).then(hasCredential => {
      if (hasCredential || !activeSession || activeSession.uid !== session.uid || deviceEnrollButton) return;
      deviceEnrollButton = document.createElement('button');
      deviceEnrollButton.type = 'button';
      deviceEnrollButton.className = 'kh-device-enroll-button';
      deviceEnrollButton.textContent = 'تفعيل الدخول بالبصمة على هذا الجهاز';
      deviceEnrollButton.addEventListener('click', async () => {
        deviceEnrollButton.disabled = true;
        try {
          await deviceUnlock.enroll(session.uid);
          deviceEnrollButton.textContent = 'تم تفعيل الدخول بالبصمة';
          deviceEnrollButton.disabled = true;
        } catch (error) {
          deviceEnrollButton.disabled = false;
          if (typeof root.alert === 'function') root.alert('تعذر تفعيل الدخول بالبصمة: ' +
            String(error && (error.code || error.message) || error));
        }
      });
      brand.appendChild(deviceEnrollButton);
    }).catch(() => {});
  }
  function refreshDeviceUnlockAvailability() {
    const user = firebase && firebase.auth && firebase.auth.currentUser;
    if (!user || !user.uid || !deviceUnlock.supported()) {
      if (deviceUnlockPanel) deviceUnlockPanel.hidden = true;
      return;
    }
    ensureDeviceUnlockPanel();
    deviceUnlock.hasCredential(user.uid).then(hasCredential => {
      if (deviceUnlockPanel) deviceUnlockPanel.hidden = !hasCredential;
    }).catch(() => {
      if (deviceUnlockPanel) deviceUnlockPanel.hidden = true;
    });
  }
  function loadScript(path) {
    return new Promise((resolve, reject) => {
      if (typeof path !== 'string' || !/^js\/[a-z0-9-]+\.js(?:\?v=\d+)?$/i.test(path)) {
        reject(new Error('RUNTIME_SCRIPT_PATH_NOT_APPROVED'));
        return;
      }
      const script = document.createElement('script');
      script.src = path;
      script.async = false;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('RUNTIME_SCRIPT_LOAD_FAILED:' + path));
      (document.head || document.body).appendChild(script);
    });
  }
  function prepareStorage(session) {
    if (!root.KHLocalIsolation || typeof root.KHLocalIsolation.createStorageFacade !== 'function') {
      throw new Error('LOCAL_STORAGE_ISOLATION_NOT_AVAILABLE');
    }
    return root.KHLocalIsolation.createStorageFacade(root.localStorage, {
      authorized: true,
      uid: session.uid,
      storeId: session.storeId,
      role: session.role,
      legacyOwnerUid: session.role === 'manager' ? session.uid : null
    });
  }
  function renderSession(state) {
    const status = state && state.state;
    const hadActiveSession = !!activeSession;
    const ready = status === 'ready' && state.session;
    if (document.body && document.body.classList && typeof document.body.classList.toggle === 'function') {
      document.body.classList.toggle('kh-employee-role', !!(ready && state.session.role === 'employee'));
    }
    if (ready) {
      appRoot.hidden = false;
      authRoot.hidden = true;
      if (inviteRoot) inviteRoot.hidden = state.session.role !== 'manager';
      if (employeeSyncButton) employeeSyncButton.hidden = state.session.role !== 'employee';
      if (managerSyncButton) managerSyncButton.hidden = state.session.role !== 'manager';
      activeSession = state.session;
      offerDeviceEnrollment(state.session);
    } else {
      if (status === 'idle') refreshDeviceUnlockAvailability();
      if (status === 'signed-out' && deviceUnlockPanel) deviceUnlockPanel.hidden = true;
      appRoot.hidden = true;
      authRoot.hidden = false;
      if (inviteRoot) inviteRoot.hidden = true;
      if (employeeSyncButton) employeeSyncButton.hidden = true;
      if (managerSyncButton) managerSyncButton.hidden = true;
      if (status === 'signed-out' || status === 'stopped' || status === 'access-denied' || status === 'error') {
        activeSession = null;
        managerInvitationAdapter = null;
        activeStoreRuntime = null;
        activeSaveHook = null;
        if (status === 'signed-out' && hadActiveSession && root.location && typeof root.location.reload === 'function') {
          root.location.reload();
        }
      }
    }
    if (typeof options.onState === 'function') options.onState(state);
  }

  const view = modules.createEmployeeLoginView({
    root: authRoot,
    hasInvitation: () => !!inviteContext
  });

  const firebaseBridge = modules.firebaseBridge.create({
    config,
    loadModules: () => modules.firebaseSdkModuleLoader.create({
      importModule: url => import(url)
    }).load()
  });

  composition = modules.createEmployeeAuthComposition({
    view,
    onState: renderSession,
    runtimeOptions: {
      initializeFirebase: async () => {
        firebase = await firebaseBridge.initialize();
        return firebase;
      },
      createAuthController: ({ firebase: f, onState, onAuthorized }) =>
        modules.createEmployeeFirebaseAuthController({
          db: f.db,
          auth: f.auth,
          authSdk: f.authSdk,
          firestoreSdk: f.firestoreSdk,
          inviteContext,
          onState,
          onAuthorized
        }),
      createScriptLoader: loaderOptions => {
        if (!root.KHRuntimeScriptLoader || typeof root.KHRuntimeScriptLoader.create !== 'function') {
          throw new Error('AUTH_FIRST_SCRIPT_LOADER_NOT_AVAILABLE');
        }
        return root.KHRuntimeScriptLoader.create(loaderOptions);
      },
      createStoreRuntime: runtimeOptions => {
        activeSession = runtimeOptions.session;
        if (runtimeOptions.session.role === 'manager') {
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
            if (result && result.committed === true) setEmployeeSaveStatus('تم حفظ التعديلات.');
            return result;
          },
          onError: error => {
            const message = 'تعذر حفظ التعديلات: ' + String(error && (error.code || error.message) || error);
            if (typeof options.onSaveError === 'function') options.onSaveError(error);
            else setEmployeeSaveStatus(message);
          }
        });
        return activeSaveHook;
      },
      onState: renderSession
    }
  });

  async function createInvite(email) {
    if (!activeSession || activeSession.role !== 'manager' || !managerInvitationAdapter) {
      throw new Error('ACTIVE_MANAGER_SESSION_REQUIRED');
    }
    const invite = await managerInvitationAdapter.createInvite(email);
    const url = new URL(root.location.href);
    url.search = '';
    url.searchParams.set('storeId', invite.storeId);
    url.searchParams.set('inviteId', invite.inviteId);
    const result = Object.freeze({ ...invite, url: url.toString() });
    setStatus('رابط دعوة الموظف: ' + result.url);
    return result;
  }

  async function refreshStoreData() {
    if (!activeSession || activeSession.role !== 'manager' || !activeStoreRuntime ||
        typeof activeStoreRuntime.refreshManagerOperationalState !== 'function' ||
        typeof activeStoreRuntime.publishManagerSnapshot !== 'function') {
      throw new Error('ACTIVE_MANAGER_SYNC_RUNTIME_REQUIRED');
    }
    await activeStoreRuntime.refreshManagerOperationalState();
    await activeStoreRuntime.publishManagerSnapshot();
    setStatus('تم استلام تغييرات الموظفين وتحديث البيانات المشتركة.');
    return Object.freeze({ refreshed: true, storeId: activeSession.storeId });
  }

  async function refreshEmployeeData() {
    if (!activeSession || activeSession.role !== 'employee' || !activeStoreRuntime ||
        typeof activeStoreRuntime.refreshEmployeeSnapshot !== 'function' ||
        !activeSaveHook || typeof activeSaveHook.flush !== 'function') {
      throw new Error('ACTIVE_EMPLOYEE_SYNC_RUNTIME_REQUIRED');
    }
    let saved;
    do {
      saved = await activeSaveHook.flush();
      if (!saved || saved.committed !== true) {
        throw saved && saved.error || new Error('EMPLOYEE_PENDING_CHANGES_NOT_SAVED');
      }
    } while (typeof activeSaveHook.pending === 'function' && activeSaveHook.pending());
    await activeStoreRuntime.refreshEmployeeSnapshot();
    setEmployeeSaveStatus('تم تحديث البيانات المشتركة.');
    return Object.freeze({ refreshed: true, storeId: activeSession.storeId });
  }

  async function refreshEmployees() {
    if (!activeSession || activeSession.role !== 'manager' || !managerInvitationAdapter) {
      throw new Error('ACTIVE_MANAGER_SESSION_REQUIRED');
    }
    const employees = await managerInvitationAdapter.listEmployees();
    if (employeeList) {
      employeeList.replaceChildren();
      employees.forEach(employee => {
        const row = document.createElement('div');
        const label = document.createElement('span');
        label.textContent = employee.email + (employee.active ? ' — نشط' : ' — معطّل');
        row.appendChild(label);
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = employee.active ? 'تعطيل' : 'إعادة تفعيل';
        button.addEventListener('click', async () => {
          button.disabled = true;
          const nextActive = !employee.active;
          try {
            await managerInvitationAdapter.setEmployeeActive(employee.uid, nextActive);
            setStatus(nextActive ? 'تمت إعادة تفعيل حساب الموظف.' : 'تم تعطيل حساب الموظف.');
            await refreshEmployees();
          } catch (error) {
            setStatus((nextActive ? 'تعذرت إعادة تفعيل الموظف: ' : 'تعذر تعطيل الموظف: ') +
              String(error && (error.code || error.message) || error));
            button.disabled = false;
          }
        });
        row.appendChild(button);
        employeeList.appendChild(row);
      });
    }
    return employees;
  }

  if (inviteButton) inviteButton.addEventListener('click', async () => {
    inviteButton.disabled = true;
    try {
      if (!inviteEmail || !inviteEmail.value.trim()) throw new Error('EMPLOYEE_EMAIL_REQUIRED');
      const invite = await createInvite(inviteEmail.value.trim());
      setStatus('انسخ رابط الدعوة وشاركه مع الموظف: ' + invite.url);
    } catch (error) {
      setStatus('تعذر إنشاء الدعوة: ' + String(error && (error.code || error.message) || error));
    } finally {
      inviteButton.disabled = false;
    }
  });
  if (managerSyncButton) managerSyncButton.addEventListener('click', async () => {
    managerSyncButton.disabled = true;
    try { await refreshStoreData(); }
    catch (error) { setStatus('تعذرت مزامنة بيانات الموظفين: ' + String(error && (error.code || error.message) || error)); }
    finally { managerSyncButton.disabled = false; }
  });
  if (employeeSyncButton) employeeSyncButton.addEventListener('click', async () => {
    employeeSyncButton.disabled = true;
    try { await refreshEmployeeData(); }
    catch (error) { setEmployeeSaveStatus('تعذر تحديث البيانات: ' + String(error && (error.code || error.message) || error)); }
    finally { employeeSyncButton.disabled = false; }
  });
  if (inviteRefresh) inviteRefresh.addEventListener('click', () => {
    void refreshEmployees().catch(error => setStatus('تعذر تحميل الموظفين: ' + String(error && (error.code || error.message) || error)));
  });

  return Object.freeze({
    start: async () => {
      if (started) throw new Error('EMPLOYEE_APP_BOOTSTRAP_ALREADY_STARTED');
      started = true;
      appRoot.hidden = true;
      authRoot.hidden = false;
      if (inviteRoot) inviteRoot.hidden = true;
      await composition.start();
      return Object.freeze({ started: true });
    },
    signOut: async () => {
      if (!composition || !composition.runtime || typeof composition.runtime.signOut !== 'function') {
        throw new Error('AUTH_SIGN_OUT_UNAVAILABLE');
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
      if (document.body && document.body.classList && typeof document.body.classList.toggle === 'function') document.body.classList.toggle('kh-employee-role', false);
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

module.exports = { createEmployeeAppBootstrap };
