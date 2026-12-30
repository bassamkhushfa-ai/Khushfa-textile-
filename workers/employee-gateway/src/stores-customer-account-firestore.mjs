/**
 * Stores-native customer accounts.
 * No legacy invoices or balances are imported; accounts start from an explicit
 * opening balance and are scoped to one stores/{storeId} workspace.
 */
import { planStoresCustomerAccountCreate } from "./stores-customer-account-plan.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const safeStoreId = value => {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id.includes("|")) fail("invalid_store_id");
  return id;
};

function assertSession(session, roles) {
  if (!session || !roles.includes(session.role) || session.emailVerified !== true ||
      typeof session.email !== "string" || !session.email.trim() ||
      typeof session.uid !== "string" || !session.uid.trim()) {
    fail("verified_active_store_member_required");
  }
  return {
    uid: session.uid,
    storeId: safeStoreId(session.storeId),
    role: session.role
  };
}

export function createStoresCustomerAccountService(api, db, session) {
  if (!api || !db) fail("firestore_api_missing");
  for (const name of ["doc", "collection", "getDocs", "runTransaction", "serverTimestamp"]) {
    if (typeof api[name] !== "function") fail("firestore_api_missing_" + name);
  }
  const actor = assertSession(session, ["manager", "employee"]);
  const root = ["stores", actor.storeId];
  const accounts = api.collection(db, ...root, "customerAccounts");
  const accountRef = id => api.doc(db, ...root, "customerAccounts", id);

  async function listAccounts() {
    const snapshot = await api.getDocs(accounts);
    const rows = snapshot.docs.map(document => ({
      id: document.id,
      ...document.data()
    })).filter(account => account.status === "active");
    rows.sort((a, b) => String(a.name).localeCompare(String(b.name), "ar"));
    return Object.freeze(rows);
  }

  async function createAccount(input = {}) {
    if (actor.role !== "manager") fail("verified_active_store_manager_required");
    const plan = planStoresCustomerAccountCreate({
      ...input,
      createdAt: Number.isSafeInteger(input.createdAt) ? input.createdAt : Date.now(),
      actorUid: actor.uid
    });
    const target = accountRef(plan.accountId);
    return api.runTransaction(db, async transaction => {
      const existing = await transaction.get(target);
      if (existing.exists()) fail("customer_account_already_exists");
      const stamp = api.serverTimestamp();
      transaction.set(target, {
        ...plan,
        createdAt: stamp,
        updatedAt: stamp
      });
      return Object.freeze({
        accountId: plan.accountId,
        name: plan.name,
        openingBalance: plan.openingBalance,
        balance: plan.balance,
        currency: plan.currency,
        status: plan.status
      });
    });
  }

  return Object.freeze({ listAccounts, createAccount });
}
