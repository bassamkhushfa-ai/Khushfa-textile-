'use strict';

/*
 * Browser packaging boundary for the employee-access prototype.
 * This only exposes tested modules; it does not initialize Firebase,
 * start the accounting app, or connect to production HTML.
 */
const firebaseBridge = require('./firebase-singleton-bridge');
const firebaseSdkModuleLoader = require('./firebase-sdk-module-loader');
const {
  createEmployeeFirebaseAuthController,
  createManagerInvitationAdapter
} = require('./employee-auth-firebase-adapter');
const { createEmployeeStoreSync } = require('./employee-store-sync-factory');
const { createEmployeeKappRuntimeAdapter } = require('./employee-kapp-runtime-adapter');
const { createEmployeeKappStoreRuntime } = require('./employee-kapp-store-runtime');
const { createEmployeeBrowserRuntime } = require('./employee-browser-runtime');
const { createEmployeeKappSaveHook } = require('./employee-kapp-save-hook');
const { createEmployeeAppBootstrap } = require('./employee-app-bootstrap');
const { createEmployeeAuthShell } = require('./employee-auth-shell');
const { createEmployeeAuthComposition } = require('./employee-auth-composition');
const { createEmployeeLoginView } = require('./employee-login-view');
const { createEmployeeDeviceUnlock } = require('./employee-device-unlock');
const { createEmployeeKappRemotePayload } = require('./employee-kapp-remote-payload');
const {
  inspectKappSnapshot,
  assertCompleteEmployeeRuntimeCoverage
} = require('./employee-kapp-runtime-compatibility');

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
})(typeof window !== 'undefined' ? window : globalThis);
