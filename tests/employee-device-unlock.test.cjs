'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeDeviceUnlock } = require('../js/employee-device-unlock');

test('device unlock fails closed when WebAuthn is unavailable or page is not secure', async () => {
  const root = {
    isSecureContext: false,
    navigator: { credentials: { create: async () => ({}), get: async () => ({}) } },
    PublicKeyCredential: function(){},
    indexedDB: {},
    crypto: { getRandomValues: value => value }
  };
  const unlock = createEmployeeDeviceUnlock({ root, indexedDB: root.indexedDB });
  assert.equal(unlock.supported(), false);
  await assert.rejects(unlock.enroll('uid-1'), /DEVICE_BIOMETRIC_NOT_SUPPORTED/);
  await assert.rejects(unlock.unlock('uid-1'), /DEVICE_BIOMETRIC_NOT_SUPPORTED/);
});

test('device unlock requires a non-empty Firebase UID', async () => {
  const root = {
    isSecureContext: true,
    location: { hostname: 'example.test', origin: 'https://example.test' },
    navigator: { credentials: { create: async () => ({}), get: async () => ({}) } },
    PublicKeyCredential: function(){},
    indexedDB: {},
    crypto: { getRandomValues: value => value, subtle: { digest: async () => new ArrayBuffer(32) } },
    btoa: value => value,
    atob: value => value
  };
  const unlock = createEmployeeDeviceUnlock({ root, indexedDB: root.indexedDB });
  assert.equal(unlock.supported(), true);
  await assert.rejects(unlock.enroll(''), /AUTH_UID_REQUIRED/);
  await assert.rejects(unlock.unlock(''), /AUTH_UID_REQUIRED/);
});
console.log('employee device unlock tests passed');
