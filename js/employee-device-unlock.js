'use strict';

/* Device-local WebAuthn unlock. No password, Firebase token, or biometric data is stored.
 * IndexedDB stores only a credential ID and public key; the platform retains the private key.
 * This is a local gate for a persisted Firebase session, not a replacement for Firebase auth.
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
      indexedDB && crypto && crypto.subtle && crypto.getRandomValues &&
      root.PublicKeyCredential);
  }
  function bytes(length) {
    const value = new Uint8Array(length);
    crypto.getRandomValues(value);
    return value;
  }
  function base64url(value) {
    let binary = '';
    new Uint8Array(value).forEach(byte => { binary += String.fromCharCode(byte); });
    return root.btoa(binary).split('+').join('-').split('/').join('_').replace(/=+$/g, '');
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
        let request;
        try { request = operation(store); } catch (error) { reject(error); return; }
        tx.oncomplete = () => resolve(request && request.result);
        tx.onerror = () => reject(tx.error || new Error('DEVICE_UNLOCK_DB_TRANSACTION_FAILED'));
        tx.onabort = () => reject(tx.error || new Error('DEVICE_UNLOCK_DB_TRANSACTION_ABORTED'));
      });
    } finally { db.close(); }
  }
  async function get(uid) {
    if (typeof uid !== 'string' || !uid.trim()) throw new Error('AUTH_UID_REQUIRED');
    return transact('readonly', store => store.get(uid));
  }
  async function save(uid, record) {
    return transact('readwrite', store => store.put(record, uid));
  }
  async function remove(uid) {
    if (typeof uid !== 'string' || !uid.trim()) throw new Error('AUTH_UID_REQUIRED');
    return transact('readwrite', store => store.delete(uid));
  }
  function decodeCbor(input, start) {
    const data = input instanceof Uint8Array ? input : new Uint8Array(input);
    let offset = start || 0;
    function readLength(additional) {
      if (additional < 24) return additional;
      if (additional === 24) return data[offset++];
      if (additional === 25) { const n = data[offset] * 256 + data[offset + 1]; offset += 2; return n; }
      if (additional === 26) {
        const n = data[offset] * 0x1000000 + (data[offset + 1] << 16) +
          (data[offset + 2] << 8) + data[offset + 3]; offset += 4; return n;
      }
      throw new Error('DEVICE_UNLOCK_CBOR_LENGTH_UNSUPPORTED');
    }
    function item() {
      const initial = data[offset++];
      if (initial === undefined) throw new Error('DEVICE_UNLOCK_CBOR_TRUNCATED');
      const major = initial >> 5, additional = initial & 31;
      if (major === 7) {
        if (additional === 20) return false;
        if (additional === 21) return true;
        if (additional === 22) return null;
        throw new Error('DEVICE_UNLOCK_CBOR_SIMPLE_UNSUPPORTED');
      }
      const length = readLength(additional);
      if (major === 0) return length;
      if (major === 1) return -1 - length;
      if (major === 2) { const value = data.slice(offset, offset + length); offset += length; return value; }
      if (major === 3) { const value = new TextDecoder().decode(data.slice(offset, offset + length)); offset += length; return value; }
      if (major === 4) { const values = []; for (let i = 0; i < length; i++) values.push(item()); return values; }
      if (major === 5) {
        const map = new Map();
        for (let i = 0; i < length; i++) map.set(item(), item());
        return map;
      }
      if (major === 6) return item();
      throw new Error('DEVICE_UNLOCK_CBOR_TYPE_UNSUPPORTED');
    }
    const value = item();
    return { value, offset };
  }
  function parseClientData(buffer, expectedChallenge, expectedType) {
    let data;
    try { data = JSON.parse(new TextDecoder().decode(buffer)); }
    catch (_) { throw new Error('DEVICE_UNLOCK_CLIENT_DATA_INVALID'); }
    if (data.type !== expectedType || data.challenge !== expectedChallenge ||
        data.origin !== root.location.origin) throw new Error('DEVICE_UNLOCK_ORIGIN_OR_CHALLENGE_MISMATCH');
    return data;
  }
  function verifyRpId(authData) {
    if (authData.length < 37) throw new Error('DEVICE_UNLOCK_AUTH_DATA_INVALID');
    const flags = authData[32];
    if ((flags & 0x01) === 0 || (flags & 0x04) === 0) {
      throw new Error('DEVICE_USER_VERIFICATION_REQUIRED');
    }
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(root.location.hostname))
      .then(hash => {
        const expected = new Uint8Array(hash);
        for (let i = 0; i < 32; i++) if (authData[i] !== expected[i]) {
          throw new Error('DEVICE_UNLOCK_RP_ID_MISMATCH');
        }
      });
  }
  function publicKeyFromAttestation(attestationObject) {
    const decoded = decodeCbor(new Uint8Array(attestationObject)).value;
    const authData = decoded && decoded.get('authData');
    if (!(authData instanceof Uint8Array) || authData.length < 55) {
      throw new Error('DEVICE_UNLOCK_ATTESTATION_INVALID');
    }
    const flags = authData[32];
    if ((flags & 0x40) === 0) throw new Error('DEVICE_UNLOCK_CREDENTIAL_DATA_MISSING');
    let offset = 37 + 16;
    const idLength = authData[offset] * 256 + authData[offset + 1];
    offset += 2;
    const credentialId = authData.slice(offset, offset + idLength);
    offset += idLength;
    const cose = decodeCbor(authData, offset).value;
    if (!(cose instanceof Map) || cose.get(1) !== 2 || cose.get(3) !== -7 ||
        cose.get(-1) !== 1 || !(cose.get(-2) instanceof Uint8Array) ||
        !(cose.get(-3) instanceof Uint8Array)) {
      throw new Error('DEVICE_UNLOCK_UNSUPPORTED_PUBLIC_KEY');
    }
    return { authData, credentialId, x: base64url(cose.get(-2)), y: base64url(cose.get(-3)) };
  }
  function derToP1363(signature) {
    const der = new Uint8Array(signature);
    if (der.length < 8 || der[0] !== 0x30) throw new Error('DEVICE_UNLOCK_SIGNATURE_FORMAT_INVALID');
    let offset = 2;
    if (der[offset++] !== 0x02) throw new Error('DEVICE_UNLOCK_SIGNATURE_FORMAT_INVALID');
    const rLength = der[offset++];
    let r = der.slice(offset, offset + rLength); offset += rLength;
    if (der[offset++] !== 0x02) throw new Error('DEVICE_UNLOCK_SIGNATURE_FORMAT_INVALID');
    const sLength = der[offset++];
    let s = der.slice(offset, offset + sLength);
    while (r.length > 32 && r[0] === 0) r = r.slice(1);
    while (s.length > 32 && s[0] === 0) s = s.slice(1);
    if (r.length > 32 || s.length > 32) throw new Error('DEVICE_UNLOCK_SIGNATURE_FORMAT_INVALID');
    const raw = new Uint8Array(64);
    raw.set(r, 32 - r.length);
    raw.set(s, 64 - s.length);
    return raw;
  }
  async function enroll(uid) {
    let stage = 'support-check';
    try {
    if (!supported()) throw new Error('DEVICE_BIOMETRIC_NOT_SUPPORTED');
    if (typeof uid !== 'string' || !uid.trim()) throw new Error('AUTH_UID_REQUIRED');
    stage = 'prepare-challenge';
    const challenge = bytes(32);
    stage = 'prepare-user-id';
    const userId = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid));
    stage = 'webauthn-create';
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
    stage = 'validate-credential';
    if (!credential || !credential.rawId || !credential.response ||
        !credential.response.clientDataJSON || !credential.response.attestationObject) {
      throw new Error('DEVICE_UNLOCK_REGISTRATION_INVALID');
    }
    stage = 'validate-client-data';
    parseClientData(credential.response.clientDataJSON, base64url(challenge), 'webauthn.create');
    stage = 'parse-attestation';
    const key = publicKeyFromAttestation(credential.response.attestationObject);
    if (base64url(key.credentialId) !== base64url(credential.rawId)) {
      throw new Error('DEVICE_UNLOCK_CREDENTIAL_MISMATCH');
    }
    stage = 'verify-authenticator';
    await verifyRpId(key.authData);
    stage = 'save-device-record';
    await save(uid, {
      credentialId: base64url(credential.rawId),
      publicKey: { x: key.x, y: key.y }
    });
    return Object.freeze({ enrolled: true });
    } catch (error) {
      const detail = error && (error.name ? error.name + ': ' : '') + (error.message || String(error));
      throw new Error('DEVICE_ENROLL_STAGE_' + stage + ': ' + detail);
    }
  }
  async function unlock(uid) {
    if (!supported()) throw new Error('DEVICE_BIOMETRIC_NOT_SUPPORTED');
    const record = await get(uid);
    if (!record || !record.credentialId || !record.publicKey) {
      throw new Error('DEVICE_BIOMETRIC_NOT_ENROLLED');
    }
    const challenge = bytes(32);
    const credential = await credentials.get({ publicKey: {
      challenge,
      rpId: root.location.hostname,
      allowCredentials: [{ type: 'public-key', id: fromBase64url(record.credentialId) }],
      userVerification: 'required',
      timeout: 60000
    }});
    if (!credential || !credential.rawId || base64url(credential.rawId) !== record.credentialId) {
      throw new Error('DEVICE_UNLOCK_CREDENTIAL_MISMATCH');
    }
    const response = credential.response;
    if (!response || !response.clientDataJSON || !response.authenticatorData || !response.signature) {
      throw new Error('DEVICE_UNLOCK_ASSERTION_INVALID');
    }
    parseClientData(response.clientDataJSON, base64url(challenge), 'webauthn.get');
    const authData = new Uint8Array(response.authenticatorData);
    await verifyRpId(authData);
    const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', response.clientDataJSON));
    const signedData = new Uint8Array(authData.length + clientHash.length);
    signedData.set(authData, 0); signedData.set(clientHash, authData.length);
    const key = await crypto.subtle.importKey('jwk', {
      kty: 'EC', crv: 'P-256', x: record.publicKey.x, y: record.publicKey.y, ext: true
    }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, key, derToP1363(response.signature), signedData);
    if (!valid) throw new Error('DEVICE_UNLOCK_SIGNATURE_INVALID');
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
