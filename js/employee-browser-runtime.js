'use strict';

/*
 * Auth-first browser composition. This remains an isolated prototype until
 * index.html is deliberately migrated. All Firebase and DOM-facing behavior
 * is injected; this module never initializes Firebase or touches production.
 */
function createEmployeeBrowserRuntime(options) {
  options = options || {};
  for (const key of ['initializeFirebase','createAuthController','createScriptLoader',
    'createStoreRuntime','getKapp','prepareStorage','loadScript','onState']) {
    if (typeof options[key] !== 'function') throw new TypeError(key + ' callback required');
  }
  let firebase = null, authController = null, activeSession = null;
  let loader = null, storeRuntime = null, saveHook = null, generation = 0, activeTicket = null, started = false;

  function emit(state) { options.onState(Object.freeze(state)); }
  function stopRuntime() {
    generation++;
    if (saveHook && typeof saveHook.stop === 'function') saveHook.stop();
    saveHook = null;
    activeSession = null;
    activeTicket = null;
    storeRuntime = null;
    loader = null;
    if (typeof options.stopStoreRuntime === 'function') options.stopStoreRuntime();
  }
  function isCurrent(session, ticket) {
    const user = firebase && firebase.auth && firebase.auth.currentUser;
    return started && ticket === generation && !!activeSession &&
      activeSession.uid === session.uid &&
      activeSession.storeId === session.storeId &&
      activeSession.role === session.role &&
      !!user && user.uid === session.uid && user.emailVerified === true;
  }
  async function authorize(session) {
    stopRuntime();
    const ticket = generation;
    activeTicket = ticket;
    activeSession = session;
    emit({status:'runtime-loading',uid:session.uid,role:session.role});
    loader = options.createScriptLoader({
      loadScript: options.loadScript,
      prepareStorage: options.prepareStorage,
      isSessionCurrent: candidate => isCurrent(candidate,ticket),
      startStoreSync: async candidate => {
        if (!isCurrent(candidate,ticket)) throw new Error('AUTH_SESSION_STALE');
        const kapp = options.getKapp();
        if (!kapp) throw new Error('KAPP_NOT_READY');
        storeRuntime = options.createStoreRuntime({
          session:candidate,db:firebase.db,auth:firebase.auth,
          sdk:firebase.firestoreSdk,kapp,
          isSessionCurrent: value => isCurrent(value,ticket)
        });
        if (candidate.role === 'manager') {
          if (typeof storeRuntime.refreshManagerOperationalState !== 'function') {
            throw new Error('MANAGER_OPERATIONAL_READBACK_NOT_AVAILABLE');
          }
          // Reconcile employee writes before publishing a fresh employee view;
          // otherwise a stale manager snapshot could overwrite employee edits.
          await storeRuntime.refreshManagerOperationalState();
          await storeRuntime.publishManagerSnapshot();
        } else {
          await storeRuntime.refreshEmployeeSnapshot();
          if (typeof options.installEmployeeSaveHook === 'function') {
            saveHook = options.installEmployeeSaveHook({
              session:candidate,
              commit:async()=>{
                if (!isCurrent(candidate,ticket)) throw new Error('AUTH_SESSION_STALE');
                if (!storeRuntime || typeof storeRuntime.commitEmployeeSnapshot !== 'function') {
                  throw new Error('EMPLOYEE_WRITE_RUNTIME_NOT_AVAILABLE');
                }
                const result = await storeRuntime.commitEmployeeSnapshot();
                if (!isCurrent(candidate,ticket)) throw new Error('AUTH_SESSION_STALE');
                return result;
              }
            });
          }
        }
        if (!isCurrent(candidate,ticket)) throw new Error('AUTH_SESSION_STALE');
      }
    });
    await loader.start(session);
  }
  function handleAuthState(state) {
    if (state.state === 'ready' && state.session) return;
    if (state.state === 'signed-out' || state.state === 'stopped' ||
        state.state === 'access-denied' || state.state === 'email-unverified' ||
        state.state === 'error') stopRuntime();
  }
  async function start() {
    if (started) throw new Error('BROWSER_RUNTIME_ALREADY_STARTED');
    started = true;
    try {
      firebase = await options.initializeFirebase();
      if (!firebase || !firebase.auth || !firebase.db || !firebase.authSdk ||
          !firebase.firestoreSdk) throw new Error('FIREBASE_SINGLETON_INVALID');
      authController = options.createAuthController({
        firebase,
        onState: state => { handleAuthState(state); emit(state); },
        onAuthorized: authorize
      });
      authController.start();
      return Object.freeze({status:'started'});
    } catch (error) {
      started = false;
      stopRuntime();
      emit({status:'error',error:String(error && (error.code || error.message) || error)});
      throw error;
    }
  }
  async function stop() {
    started = false;
    stopRuntime();
    if (authController) authController.stop();
    authController = null;
    firebase = null;
    emit({status:'stopped'});
  }
  function authCall(method,args) {
    if (!authController || typeof authController[method] !== 'function') {
      throw new Error('AUTH_CONTROLLER_METHOD_UNAVAILABLE:' + method);
    }
    return authController[method].apply(authController,args || []);
  }
  return Object.freeze({
    start,stop,
    signIn:(email,password)=>authCall('signIn',[email,password]),
    unlockPersistedSession:()=>{
      const user=firebase&&firebase.auth&&firebase.auth.currentUser;
      if(!user||!user.uid)throw new Error('PERSISTED_FIREBASE_SESSION_REQUIRED');
      return authCall('authorize',[user]);
    },
    createEmployeeAccount:(email,password)=>authCall('createEmployeeAccount',[email,password]),
    createManagerAccount:(email,password)=>authCall('createManagerAccount',[email,password]),
    resetPassword:(email)=>authCall('resetPassword',[email]),
    resendVerification:()=>authCall('resendVerification'),
    refreshVerification:()=>authCall('refreshVerification'),
    signOut:async()=>{
      if(saveHook&&typeof saveHook.flush==='function'){
        let result;
        do {
          result=await saveHook.flush();
          if(!result||result.committed!==true){
            const error=result&&result.error||new Error('EMPLOYEE_PENDING_CHANGES_NOT_SAVED');
            throw error;
          }
        } while(typeof saveHook.pending==='function'&&saveHook.pending());
      }
      return authCall('signOut');
    },
    commitEmployeeSnapshot:async()=>{
      if (!activeSession || activeSession.role !== 'employee' || !storeRuntime ||
          typeof storeRuntime.commitEmployeeSnapshot !== 'function') {
        throw new Error('EMPLOYEE_WRITE_RUNTIME_NOT_AVAILABLE');
      }
      const session = activeSession, ticket = activeTicket;
      if (!isCurrent(session, ticket)) throw new Error('AUTH_SESSION_STALE');
      const result = await storeRuntime.commitEmployeeSnapshot();
      if (!isCurrent(session, ticket)) throw new Error('AUTH_SESSION_STALE');
      return result;
    },
    status:()=>Object.freeze({
      started,uid:activeSession && activeSession.uid || null,
      role:activeSession && activeSession.role || null,
      runtimeLoaded:!!loader && !!activeSession && activeTicket !== null &&
        isCurrent(activeSession,activeTicket) && loader.loaded().length > 0 && !loader.failed(),
      loadedScripts:loader && typeof loader.loaded === 'function' ? loader.loaded().length : 0
    })
  });
}
module.exports = { createEmployeeBrowserRuntime };
