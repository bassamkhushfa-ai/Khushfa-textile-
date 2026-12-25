'use strict';
const assert = require('node:assert/strict');
const { createEmployeeAuthComposition } = require('../js/employee-auth-composition');

(async () => {
  const renders = [];
  let authStateCallback, boundViewController = null;
  const view = {
    render: state => renders.push(state),
    readCredentials: () => ({ email: 'employee@example.com', password: 'secret1' }),
    setBusy: () => {},
    setMode: () => {},
    hasInvitation: () => false,
    bind: controller => { boundViewController = controller; }
  };
  const runtimeOptions = {
    initializeFirebase: async () => ({
      auth: { currentUser: null },
      db: {},
      authSdk: {},
      firestoreSdk: {}
    }),
    createAuthController: ({ onState }) => {
      authStateCallback = onState;
      return {
        start: () => onState({ state: 'email-unverified', uid: 'employee-1' }),
        stop: () => {},
        signIn: async () => {},
        createEmployeeAccount: async () => {},
        resendVerification: async () => {},
        refreshVerification: async () => {},
        signOut: async () => {}
      };
    },
    createScriptLoader: () => ({ start: async () => {}, loaded: () => [], failed: () => false }),
    createStoreRuntime: () => ({}),
    getKapp: () => ({}),
    prepareStorage: async () => {},
    loadScript: async () => {}
  };
  const composition = createEmployeeAuthComposition({ runtimeOptions, view });
  await composition.start();
  assert.equal(typeof authStateCallback, 'function');
  assert.ok(boundViewController && typeof boundViewController.submit === 'function', 'login view controls must be bound to the auth shell');
  assert.ok(renders.some(x => x.status === 'email-unverified' && x.canResend));
  assert.equal(composition.runtime.status().started, true);
  await composition.stop();
  console.log('employee auth composition tests passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
