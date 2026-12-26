'use strict';

/* Device-local WebAuthn unlock. No password, Firebase token, or biometric data is stored.
 * The platform authenticator retains the private key; IndexedDB stores only its credential ID.
 * This is a convenience gate for a still-persisted Firebase session, not server authentication.
 */
function createEmployeeDeviceUnlock(options) {
  options = options || {};
  const root = options.root || (typeof window !== 'undefined' ? window : globalThis);
  const indexedDB = options.indexedDB || root.indexedDB;
  const credentials = options.credentials || (root.navigator && root.navigator.credentials);
  const crypto = options.crypto || root.crypto;
  const databaseName = options.databaseName || 'khushfa-device-unlock-v1';
  const storeName = 'credentials';

  function supported() {
    return !!(root.isSecureContext && credentials &&
      typeof credentials.create === 'function' && typeof credentials.get === 'function' &&
      indexedDB && crypto && crypto.getRandomValues && root.PublicKeyCredential);
  }
  function bytes(length) {
    const value = new Uint8Array(length);
    crypto.getRandomValues(value);
    return value;
  }
  function base64url(value) {
    let binary = '';
    new Uint8Array(value).forEach(byte => { binary += String.fromCharCode(byte); });
    return root.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function fromBase64url(value) {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = root.atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  }
  function openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('DEVICE_UNLOCK_DB_OPEN_FAILED'));
    });
  }
  async function transact(mode, operation) {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        try { result = operation(store); } catch (error) { reject(error); return; }
        tx.oncomplete = () => resolve(result && result.result);
        tx.onerror = () => reject(tx.error || new Error('DEVICE_UNLOCK_DB_TRANSACTION_FAILED'));
        tx.onabort = () => reject(tx.error || new Error('DEVICE_UNLOCK_DB_TRANSACTION_ABORTED'));
      });
    } finally { db.close(); }
  }
  async function get(uid) {
    if (typeof uid !== 'string' || !uid.trim()) throw new Error('AUTH_UID_REQUIRED');
    return transact('readonly', store => store.get(uid));
  }
  async function save(uid, credentialId) {
    return transact('readwrite', store => store.put({ credentialId }, uid));
  }
  async function remove(uid) {
    return transact('readwrite', store => store.delete(uid));
  }
  function parseClientData(buffer, expectedChallenge, expectedType) {
    let data;
    try { data = JSON.parse(new TextDecoder().decode(buffer)); }
    catch (_) { throw new Error('DEVICE_UNLOCK_CLIENT_DATA_INVALID'); }
    if (data.type !== expectedType || data.challenge !== expectedChallenge ||
        data.origin !== root.location.origin) throw new Error('DEVICE_UNLOCK_ORIGIN_OR_CHALLENGE_MISMATCH');
    return data;
  }
  async function enroll(uid) {
    if (!supported()) throw new Error('DEVICE_BIOMETRIC_NOT_SUPPORTED');
    if (typeof uid !== 'string' || !uid.trim()) throw new Error('AUTH_UID_REQUIRED');
    const challenge = bytes(32);
    const userId = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid));
    const credential = await credentials.create({ publicKey: {
      challenge,
      rp: { name: 'KHUSHFA TEXTILE', id: root.location.hostname },
      user: { id: userId, name: 'khushfa-user', displayName: 'KHUSHFA account' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'discouraged',
        requireResidentKey: false,
        userVerification: 'required'
      },
      timeout: 60000,
      attestation: 'none'
    }});
    if (!credential || !credential.rawId) throw new Error('DEVICE_BIOMETRIC_REGISTRATION_CANCELLED');
    const response = credential.response;
    if (!response || !response.clientDataJSON) throw new Error('DEVICE_UNLOCK_REGISTRATION_INVALID');
    parseClientData(response.clientDataJSON, base64url(challenge), 'webauthn.create');
    await save(uid, base64url(credential.rawId));
    return Object.freeze({ enrolled: true });
  }
  async function unlock(uid) {
    if (!supported()) throw new Error('DEVICE_BIOMETRIC_NOT_SUPPORTED');
    const record = await get(uid);
    if (!record || !record.credentialId) throw new Error('DEVICE_BIOMETRIC_NOT_ENROLLED');
    const challenge = bytes(32);
    const credential = await credentials.get({ publicKey: {
      challenge,
      rpId: root.location.hostname,
      allowCredentials: [{ type: 'public-key', id: fromBase64url(record.credentialId) }],
      userVerification: 'required',
      timeout: 60000
    }});
    if (!credential || !credential.rawId ||
        base64url(credential.rawId) !== record.credentialId) {
      throw new Error('DEVICE_UNLOCK_CREDENTIAL_MISMATCH');
    }
    const response = credential.response;
    if (!response || !response.clientDataJSON || !response.authenticatorData) {
      throw new Error('DEVICE_UNLOCK_ASSERTION_INVALID');
    }
    parseClientData(response.clientDataJSON, base64url(challenge), 'webauthn.get');
    const authData = new Uint8Array(response.authenticatorData);
    if (authData.length < 37 || (authData[32] & 0x04) === 0) {
      throw new Error('DEVICE_USER_VERIFICATION_REQUIRED');
    }
    const expectedRpIdHash = new Uint8Array(await crypto.subtle.digest(
      'SHA-256', new TextEncoder().encode(root.location.hostname)));
    for (let i = 0; i < 32; i++) {
      if (authData[i] !== expectedRpIdHash[i]) throw new Error('DEVICE_UNLOCK_RP_ID_MISMATCH');
    }
    return Object.freeze({ unlocked: true });
  }
  return Object.freeze({
    supported,
    hasCredential: async uid => !!(await get(uid)),
    enroll,
    unlock,
    remove
  });
}
if (typeof module !== 'undefined' && module.exports) module.exports = { createEmployeeDeviceUnlock };
