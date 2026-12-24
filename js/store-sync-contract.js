'use strict';

/**
 * Store-scoped sync contract prototype.
 * This module only builds/validates paths; it does not initialize Firebase,
 * read/write Firestore, or replace the production sync implementation.
 */
const PUBLIC_COLLECTIONS = Object.freeze([
  'sales', 'inventory', 'movements', 'customerAccounts', 'customerLedger', 'jobs'
]);
const PRIVATE_COLLECTIONS = Object.freeze([
  'privateFinanceSales', 'privateFinanceInventory', 'purchases'
]);

function createStoreSyncContract(session) {
  if (!session || typeof session !== 'object') throw new Error('SESSION_REQUIRED');
  const { uid, storeId, role, membershipActive, emailVerified } = session;
  if (!uid || !storeId) throw new Error('IDENTITY_REQUIRED');
  if (role !== 'manager' && role !== 'employee') throw new Error('INVALID_ROLE');
  if (membershipActive !== true) throw new Error('MEMBERSHIP_INACTIVE');
  if (emailVerified !== true) throw new Error('EMAIL_NOT_VERIFIED');

  const scope = Object.freeze({ uid: String(uid), storeId: String(storeId), role });
  const root = `stores/${scope.storeId}`;

  function collectionPath(collection, access) {
    if (PUBLIC_COLLECTIONS.includes(collection) && access === 'public') {
      return `${root}/${collection}`;
    }
    if (PRIVATE_COLLECTIONS.includes(collection) && access === 'private') {
      if (scope.role !== 'manager') throw new Error('PRIVATE_FINANCE_FORBIDDEN');
      return `${root}/${collection}`;
    }
    throw new Error('COLLECTION_ACCESS_DENIED');
  }

  function documentPath(collection, id, access) {
    if (typeof id !== 'string' || !id.trim() || id.includes('/')) {
      throw new Error('INVALID_DOCUMENT_ID');
    }
    return `${collectionPath(collection, access)}/${id}`;
  }

  return Object.freeze({
    session: scope,
    publicCollectionPath: name => collectionPath(name, 'public'),
    publicDocumentPath: (name, id) => documentPath(name, id, 'public'),
    privateCollectionPath: name => collectionPath(name, 'private'),
    privateDocumentPath: (name, id) => documentPath(name, id, 'private')
  });
}

module.exports = {
  PUBLIC_COLLECTIONS,
  PRIVATE_COLLECTIONS,
  createStoreSyncContract
};
