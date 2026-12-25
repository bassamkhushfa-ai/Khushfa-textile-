'use strict';

/*
 * Manager-only reader for employee operational source documents.
 * It reads the operational collections after checking the live manager
 * membership. It never reads employeeViews or private legacy collections.
 */
const ROOTS = Object.freeze(['sales', 'inventory', 'movements']);
const ALLOWED = Object.freeze({
  sales: new Set(['id','no','ts','d','cust','customerKey','phone','kind','type','currency','disc','note','void','rollerJobId']),
  lines: new Set(['mid','rid','name','num','roll','external','q','p']),
  priceEdits: new Set(['lineIndex','item','oldPrice','newPrice','at']),
  inventory: new Set(['id','gid','name','num','warehouse','open','ws','rt','min','external']),
  rolls: new Set(['id','name','open','warehouse']),
  movements: new Set(['id','mid','rid','t','q','ts','d'])
});
function safeData(kind, id, data) {
  const allowed = ALLOWED[kind];
  if (!allowed || !data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('MANAGER_OPERATIONAL_DOCUMENT_INVALID');
  }
  for (const [key, value] of Object.entries(data)) {
    if (!allowed.has(key) || !(value === null || ['string','number','boolean'].includes(typeof value))) {
      throw new Error('MANAGER_OPERATIONAL_SCHEMA_INVALID:' + kind + ':' + key);
    }
  }
  if (['sales','inventory','movements'].includes(kind) && String(data.id || '') !== id) {
    throw new Error('MANAGER_OPERATIONAL_ID_MISMATCH:' + kind);
  }
  return Object.freeze({ ...data });
}
function createManagerOperationalReadAdapter(options) {
  options = options || {};
  const { db, auth, sdk, session } = options;
  if (!db || !auth || !sdk) throw new TypeError('db, auth and sdk are required');
  for (const name of ['doc','getDoc','collection','getDocs']) {
    if (typeof sdk[name] !== 'function') throw new TypeError('sdk.' + name + ' is required');
  }
  if (!session || session.role !== 'manager' || !session.uid ||
      session.storeId !== session.uid || session.emailVerified !== true ||
      session.membershipActive !== true || typeof session.email !== 'string') {
    throw new Error('MANAGER_OPERATIONAL_SESSION_REQUIRED');
  }
  function assertAuth() {
    const user = auth.currentUser;
    if (!user || user.uid !== session.uid) throw new Error('AUTH_SESSION_MISMATCH');
    if (user.emailVerified !== true ||
        String(user.email || '').toLowerCase() !== session.email.toLowerCase()) {
      throw new Error('AUTH_EMAIL_MISMATCH');
    }
    return user;
  }
  async function verifyMembership() {
    const user = assertAuth();
    const ref = sdk.doc(db,'stores',session.storeId,'members',user.uid);
    const snap = await sdk.getDoc(ref);
    if (!snap || snap.exists() !== true) throw new Error('MEMBERSHIP_NOT_FOUND');
    const member = snap.data();
    if (!member || member.uid !== user.uid ||
        String(member.email || '').toLowerCase() !== user.email.toLowerCase() ||
        member.role !== 'manager' || member.active !== true) {
      throw new Error('MEMBERSHIP_NOT_ACTIVE_MANAGER');
    }
    assertAuth();
    return true;
  }
  async function listOperationalDocuments() {
    await verifyMembership();
    const docs = [];
    async function readRoot(kind) {
      const ref = sdk.collection(db,'stores',session.storeId,kind);
      const result = await sdk.getDocs(ref);
      assertAuth();
      const parents = [];
      result.forEach(snap => {
        const data = safeData(kind,snap.id,snap.data());
        docs.push({ path:'stores/'+session.storeId+'/'+kind+'/'+snap.id, data });
        parents.push(snap.id);
      });
      return parents;
    }
    const [sales, inventory] = await Promise.all([readRoot('sales'),readRoot('inventory')]);
    await Promise.all([
      ...sales.map(id => readNested('sales',id,'lines')),
      ...sales.map(id => readNested('sales',id,'priceEdits')),
      ...inventory.map(id => readNested('inventory',id,'rolls')),
      readRoot('movements')
    ]);
    await verifyMembership();
    return Object.freeze(docs.map(item => Object.freeze({
      path:item.path, data:item.data
    })));
  }
  async function readNested(parentKind,parentId,kind) {
    const ref = sdk.collection(db,'stores',session.storeId,parentKind,parentId,kind);
    const result = await sdk.getDocs(ref);
    assertAuth();
    result.forEach(snap => {
      const data = safeData(kind,snap.id,snap.data());
      docsPush(kind,parentKind,parentId,snap.id,data);
    });
  }
  function docsPush(kind,parentKind,parentId,id,data) {
    docs.push({ path:'stores/'+session.storeId+'/'+parentKind+'/'+parentId+'/'+kind+'/'+id, data });
  }
  // The collection set is fixed; callers cannot select arbitrary paths.
  return Object.freeze({ verifyMembership, listOperationalDocuments });
}
module.exports = { ROOTS, safeData, createManagerOperationalReadAdapter };
