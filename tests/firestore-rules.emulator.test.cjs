const { readFileSync } = require("node:fs");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} = require("@firebase/rules-unit-testing");
const {
  doc, collection, setDoc, getDoc, getDocs, updateDoc, writeBatch, Timestamp
} = require("firebase/firestore");
const { before, after, beforeEach, test } = require("node:test");
const assert = require("node:assert/strict");

const PROJECT = "demo-khushfa-rules";
const STORE = "manager-uid";
const MANAGER = "manager-uid";
const EMPLOYEE = "staff-uid";
const OTHER = "other-uid";
let env;

const managerMember = {
  uid: MANAGER, email: "manager@example.com",
  role: "manager", active: true, createdAt: Timestamp.now()
};
const inviteData = (overrides = {}) => ({
  email: "staff@example.com", role: "employee", status: "pending",
  createdAt: Timestamp.now(), createdBy: MANAGER,
  expiresAt: Timestamp.fromMillis(Date.now() + 5 * 24 * 60 * 60 * 1000),
  ...overrides
});
function db(uid, email, verified = true) {
  return env.authenticatedContext(uid, {
    email, email_verified: verified
  }).firestore();
}
async function seedInvite(id = "invite-1", data = inviteData()) {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "invites", id), data);
  });
}
async function seedMember(uid, data) {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "members", uid), data);
  });
}
async function acceptInvite({ inviteId = "invite-1", uid = EMPLOYEE, email = "staff@example.com", verified = true } = {}) {
  const fdb = db(uid, email, verified);
  const batch = writeBatch(fdb);
  batch.update(doc(fdb, "stores", STORE, "invites", inviteId), {
    status: "accepted", acceptedBy: uid, acceptedAt: Timestamp.now()
  });
  batch.set(doc(fdb, "stores", STORE, "members", uid), {
    uid, email, role: "employee", active: true, inviteId, createdAt: Timestamp.now()
  });
  await batch.commit();
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync("security/firestore.rules.candidate", "utf8") }
  });
});
after(async () => { if (env) await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", STORE, "members", MANAGER), managerMember);
  });
});

test("unauthorized users cannot read shared store documents", async () => {
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "privateFinanceSales", "s1")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "sales", "s1")));
});

test("a matching verified employee accepts invite with paired atomic writes", async () => {
  await seedInvite();
  await acceptInvite();
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  await assertSucceeds(getDoc(doc(employeeDb, "stores", STORE, "members", EMPLOYEE)));
});

test("invite cannot be accepted without creating membership in the same batch", async () => {
  await seedInvite();
  const fdb = db(EMPLOYEE, "staff@example.com");
  await assertFails(updateDoc(doc(fdb, "stores", STORE, "invites", "invite-1"), {
    status: "accepted", acceptedBy: EMPLOYEE, acceptedAt: Timestamp.now()
  }));
});

test("membership cannot be created without accepting invite in the same batch", async () => {
  await seedInvite();
  const fdb = db(EMPLOYEE, "staff@example.com");
  await assertFails(setDoc(doc(fdb, "stores", STORE, "members", EMPLOYEE), {
    uid: EMPLOYEE, email: "staff@example.com", role: "employee",
    active: true, inviteId: "invite-1", createdAt: Timestamp.now()
  }));
});

test("unverified, mismatched-email, expired and replayed invitations are rejected", async () => {
  await seedInvite();
  await assertFails(acceptInvite({ verified: false }));
  await assertFails(acceptInvite({ email: "intruder@example.com" }));
  await seedInvite("expired", inviteData({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) }));
  await assertFails(acceptInvite({ inviteId: "expired" }));
  await acceptInvite();
  await assertFails(acceptInvite());
});

test("employee cannot create invitations or deactivate another member", async () => {
  await seedInvite();
  await acceptInvite();
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "invites", "bad"), inviteData({
    createdBy: EMPLOYEE
  })));
  await seedMember(OTHER, {
    uid: OTHER, email: "other@example.com", role: "employee", active: true
  });
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "members", OTHER), { active: false }));
});

test("manager can deactivate an employee but cannot change their role", async () => {
  await seedMember(EMPLOYEE, {
    uid: EMPLOYEE, email: "staff@example.com", role: "employee", active: true
  });
  const managerDb = db(MANAGER, "manager@example.com");
  await assertSucceeds(updateDoc(doc(managerDb, "stores", STORE, "members", EMPLOYEE), { active: false }));
  await assertFails(updateDoc(doc(managerDb, "stores", STORE, "members", EMPLOYEE), { role: "manager" }));
});

test("employee cannot self-assign manager role or create a manager membership", async () => {
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "members", EMPLOYEE), {
    uid: EMPLOYEE, email: "staff@example.com", role: "manager",
    active: true, inviteId: "invite-1", createdAt: Timestamp.now()
  }));
});

console.log("Firestore rules emulator tests loaded");

test("inactive manager cannot invite or deactivate members", async () => {
  await seedMember(MANAGER, { ...managerMember, active: false });
  await seedMember(EMPLOYEE, {
    uid: EMPLOYEE, email: "staff@example.com", role: "employee", active: true
  });
  const managerDb = db(MANAGER, "manager@example.com");
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "invites", "inactive-manager"), inviteData()));
  await assertFails(updateDoc(doc(managerDb, "stores", STORE, "members", EMPLOYEE), { active: false }));
});

test("revoked invitation cannot be accepted", async () => {
  await seedInvite();
  const managerDb = db(MANAGER, "manager@example.com");
  await updateDoc(doc(managerDb, "stores", STORE, "invites", "invite-1"), {
    status: "revoked", revokedAt: Timestamp.now()
  });
  await assertFails(acceptInvite());
});

test("an existing member cannot be overwritten by invitation acceptance", async () => {
  await seedInvite();
  await seedMember(EMPLOYEE, {
    uid: EMPLOYEE, email: "staff@example.com", role: "employee", active: false
  });
  await assertFails(acceptInvite());
});

test("employees cannot list the member directory but managers can", async () => {
  await seedMember(EMPLOYEE, {
    uid: EMPLOYEE, email: "staff@example.com", role: "employee", active: true
  });
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  const managerDb = db(MANAGER, "manager@example.com");
  await assertFails(getDocs(collection(employeeDb, "stores", STORE, "members")));
  await assertSucceeds(getDocs(collection(managerDb, "stores", STORE, "members")));
});

test("manager cannot delete membership; deactivation is the supported action", async () => {
  await seedMember(EMPLOYEE, {
    uid: EMPLOYEE, email: "staff@example.com", role: "employee", active: true
  });
  const managerDb = db(MANAGER, "manager@example.com");
  await assertFails((async () => {
    const { deleteDoc } = require("firebase/firestore");
    return deleteDoc(doc(managerDb, "stores", STORE, "members", EMPLOYEE));
  })());
});

test("active employee can use operational projections but cannot access finance", async () => {
  await seedInvite();
  await acceptInvite();
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  const managerDb = db(MANAGER, "manager@example.com");

  await assertSucceeds(setDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public"), {
    id: "sale-public", no: "S-1", ts: 1, d: "2026-12-24", cust: "Customer", currency: "USD"
  }));
  await assertSucceeds(getDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public")));
  // Employee permissions on saved invoices are limited to price edits:
  // they cannot void a header or rewrite the purchased quantity.
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public"), {
    void: true
  }));
  await assertSucceeds(updateDoc(doc(managerDb, "stores", STORE, "sales", "sale-public"), {
    void: true
  }));
  await updateDoc(doc(managerDb, "stores", STORE, "sales", "sale-public"), { void: false });
  await assertSucceeds(setDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public", "priceEdits", "edit-1"), {
    lineIndex: 0, item: "Fabric", oldPrice: "25", newPrice: "30", at: 1
  }));
  await assertSucceeds(getDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public", "priceEdits", "edit-1")));
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public", "priceEdits", "edit-1"), {
    newPrice: "99"
  }));
  await assertFails((async () => {
    const { deleteDoc } = require("firebase/firestore");
    return deleteDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public", "priceEdits", "edit-1"));
  })());
  await assertSucceeds(setDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public", "lines", "line-1"), {
    mid: "material-public", name: "Fabric", q: "3", p: "30"
  }));
  await assertSucceeds(updateDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public", "lines", "line-1"), {
    p: "35"
  }));
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public", "lines", "line-1"), {
    q: "5"
  }));
  await assertSucceeds(updateDoc(doc(managerDb, "stores", STORE, "sales", "sale-public", "lines", "line-1"), {
    q: "5"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "sales", "sale-public", "lines", "line-leak"), {
    mid: "material-public", name: "Fabric", q: "3", p: "30", c: "10"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "sales", "embedded-lines"), {
    id: "embedded-lines", no: "S-2", ts: 2, lines: [{ name: "Fabric", c: "10" }]
  }));
  await assertSucceeds(setDoc(doc(employeeDb, "stores", STORE, "inventory", "material-public"), {
    id: "material-public", gid: "group-1", name: "Fabric", open: "20", ws: "30"
  }));
  await assertSucceeds(setDoc(doc(employeeDb, "stores", STORE, "inventory", "material-public", "rolls", "roll-1"), {
    id: "roll-1", name: "Roll 1", open: "20", warehouse: 1
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "inventory", "material-public", "rolls", "roll-leak"), {
    id: "roll-leak", name: "Roll leak", open: "20", buy: "4"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "inventory", "embedded-rolls"), {
    id: "embedded-rolls", name: "Fabric", rolls: [{ qty: "20", buy: "4" }]
  }));
  await assertSucceeds(setDoc(doc(employeeDb, "stores", STORE, "movements", "move-public"), {
    id: "move-public", mid: "material-public", q: "3", t: "out"
  }));
  await assertFails(updateDoc(doc(employeeDb, "stores", STORE, "movements", "move-public"), {
    q: "4"
  }));
  await assertSucceeds(updateDoc(doc(managerDb, "stores", STORE, "movements", "move-public"), {
    q: "4"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "movements", "move-leak"), {
    id: "move-leak", mid: "material-public", q: "3", t: "out", buy: "8"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "movements", "move-profit"), {
    id: "move-profit", mid: "material-public", q: "3", t: "out", profit: "999"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "customerAccounts", "customer-1"), {
    id: "customer-1", customerKey: "key-1", name: "Customer", phone: "0991"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "customerAccounts", "customer-leak"), {
    id: "customer-leak", customerKey: "key-leak", name: "Customer", balance: "50"
  }));
  await assertSucceeds(setDoc(doc(managerDb, "stores", STORE, "customerAccounts", "customer-1"), {
    id: "customer-1", customerKey: "key-1", name: "Customer", phone: "0991"
  }));
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "customerAccounts", "customer-leak"), {
    id: "customer-leak", customerKey: "key-leak", name: "Customer", openingBalance: "50"
  }));
  await assertSucceeds(getDoc(doc(employeeDb, "stores", STORE, "customerAccounts", "customer-1")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "customerLedger", "customer-1")));

  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "privateFinanceSales", "sale-public")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "privateFinanceInventory", "material-public")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "purchases", "purchase-1")));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "privateFinanceSales", "forged"), {
    saleId: "forged", profit: "999"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "sales", "leaks-profit"), {
    id: "leaks-profit", no: "S-3", ts: 3, profit: "999"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "inventory", "leaks-buy"), {
    id: "leaks-buy", name: "Fabric", buy: "4"
  }));

  await assertSucceeds(setDoc(doc(managerDb, "stores", STORE, "privateFinanceSales", "sale-public"), {
    saleId: "sale-public", profit: "30", lines: [{ c: "20" }]
  }));
  await assertSucceeds(getDoc(doc(managerDb, "stores", STORE, "privateFinanceSales", "sale-public")));
  await assertSucceeds(setDoc(doc(managerDb, "stores", STORE, "privateFinanceInventory", "material-public"), {
    materialId: "material-public", buy: "10"
  }));
  await assertSucceeds(setDoc(doc(managerDb, "stores", STORE, "purchases", "purchase-1"), {
    id: "purchase-1", supplier: "Supplier", total: "40"
  }));
});

test("inactive employee and active member from another store cannot access operational data", async () => {
  await seedMember(EMPLOYEE, {
    uid: EMPLOYEE, email: "staff@example.com", role: "employee", active: false
  });
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "sales", "sale-1")));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "sales", "sale-1"), {
    id: "sale-1", no: "S-5", ts: 5
  }));
  await assertFails(getDoc(doc(employeeDb, "stores", "another-store", "sales", "sale-1")));
});

test("unverified active members cannot read or write shared store data", async () => {
  await seedMember(EMPLOYEE, {
    uid: EMPLOYEE, email: "staff@example.com", role: "employee", active: true
  });
  const unverifiedDb = db(EMPLOYEE, "staff@example.com", false);
  await assertFails(getDoc(doc(unverifiedDb, "stores", STORE, "sales", "sale-1")));
  await assertFails(setDoc(doc(unverifiedDb, "stores", STORE, "sales", "sale-1"), {
    id: "sale-1", total: "10"
  }));
});


test("employee cannot read manager-seeded operational documents containing direct financial fields", async () => {
  await seedInvite();
  await acceptInvite();
  await env.withSecurityRulesDisabled(async context => {
    const fdb = context.firestore();
    await setDoc(doc(fdb, "stores", STORE, "sales", "legacy-sale-finance"), {
      id: "legacy-sale-finance", total: "90", profit: "40"
    });
    await setDoc(doc(fdb, "stores", STORE, "sales", "legacy-sale-finance", "lines", "legacy-line-finance"), {
      name: "Fabric", q: "3", p: "30", c: "10"
    });
    await setDoc(doc(fdb, "stores", STORE, "inventory", "legacy-material-finance"), {
      id: "legacy-material-finance", name: "Fabric", buy: "4"
    });
    await setDoc(doc(fdb, "stores", STORE, "inventory", "legacy-material-finance", "rolls", "legacy-roll-finance"), {
      id: "legacy-roll-finance", qty: "20", purchaseCost: "4"
    });
    await setDoc(doc(fdb, "stores", STORE, "movements", "legacy-movement-finance"), {
      id: "legacy-movement-finance", materialId: "m1", qty: "3", profit: "999"
    });
    await setDoc(doc(fdb, "stores", STORE, "customerAccounts", "legacy-customer-finance"), {
      id: "legacy-customer-finance", customerKey: "key-1", name: "Customer", openingBalance: "50"
    });
  });
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "sales", "legacy-sale-finance")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "sales", "legacy-sale-finance", "lines", "legacy-line-finance")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "inventory", "legacy-material-finance")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "inventory", "legacy-material-finance", "rolls", "legacy-roll-finance")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "movements", "legacy-movement-finance")));
  await assertFails(getDoc(doc(employeeDb, "stores", STORE, "customerAccounts", "legacy-customer-finance")));
  const managerDb = db(MANAGER, "manager@example.com");
  await assertSucceeds(getDoc(doc(managerDb, "stores", STORE, "sales", "legacy-sale-finance")));
  await assertSucceeds(getDoc(doc(managerDb, "stores", STORE, "inventory", "legacy-material-finance")));
});

test("employee read schemas reject nested and unknown data while managers retain access", async () => {
  await seedInvite();
  await acceptInvite();
  await env.withSecurityRulesDisabled(async context => {
    const fdb = context.firestore();
    await setDoc(doc(fdb, "stores", STORE, "sales", "nested-sale"), {
      id: "nested-sale", no: "S-9", note: { profit: "hidden" }
    });
    await setDoc(doc(fdb, "stores", STORE, "sales", "unknown-sale"), {
      id: "unknown-sale", no: "S-10", internalMargin: "secret"
    });
    await setDoc(doc(fdb, "stores", STORE, "sales", "nested-sale", "lines", "line-1"), {
      mid: "m1", name: "Fabric", q: "2", p: "20", metadata: { c: "8" }
    });
    await setDoc(doc(fdb, "stores", STORE, "sales", "nested-sale", "priceEdits", "edit-1"), {
      lineIndex: 0, item: "Fabric", oldPrice: "10", newPrice: "12", at: 1,
      audit: { purchaseCost: "7" }
    });
    await setDoc(doc(fdb, "stores", STORE, "inventory", "nested-material"), {
      id: "nested-material", name: "Fabric", open: "10", external: { buy: "4" }
    });
    await setDoc(doc(fdb, "stores", STORE, "inventory", "nested-material", "rolls", "nested-roll"), {
      id: "nested-roll", name: "Roll", open: "10", warehouse: 1, private: ["buy", "4"]
    });
    await setDoc(doc(fdb, "stores", STORE, "movements", "nested-move"), {
      id: "nested-move", mid: "m1", t: "out", q: "2", d: { profit: "10" }
    });
    await setDoc(doc(fdb, "stores", STORE, "customerAccounts", "nested-customer"), {
      id: "nested-customer", customerKey: "c1", name: "Customer", phone: { balance: "20" }
    });
  });
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  const managerDb = db(MANAGER, "manager@example.com");
  for (const path of [
    ["sales", "nested-sale"],
    ["sales", "unknown-sale"],
    ["sales", "nested-sale", "lines", "line-1"],
    ["sales", "nested-sale", "priceEdits", "edit-1"],
    ["inventory", "nested-material"],
    ["inventory", "nested-material", "rolls", "nested-roll"],
    ["movements", "nested-move"],
    ["customerAccounts", "nested-customer"]
  ]) {
    await assertFails(getDoc(doc(employeeDb, "stores", STORE, ...path)));
  }
  await assertSucceeds(getDoc(doc(managerDb, "stores", STORE, "sales", "nested-sale")));
  await assertSucceeds(getDoc(doc(managerDb, "stores", STORE, "inventory", "nested-material")));
});


test("employee can query isolated employee views but not source collections", async () => {
  await seedInvite();
  await acceptInvite();
  const managerDb = db(MANAGER, "manager@example.com");
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "cats", "items", "query-cat"), {
    id: "query-cat", name: "Catalog", cust: "Customer"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "whf", "items", "query-folder"), {
    id: "query-folder", name: "Warehouse"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "whs", "items", "query-whs"), {
    id: "query-whs", fid: "query-folder", name: "Fabric", num: "01", m: "10"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "invg", "items", "query-group"), {
    id: "query-group", name: "بالمن"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "inv", "items", "query-inv"), {
    id: "query-inv", gid: "query-group", name: "بالمن 1", m: "10"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "stkg", "items", "query-stock-group"), {
    id: "query-stock-group", name: "بالمن"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "cats", "items", "query-cat"), {
    id: "query-cat", name: "Catalog", cust: "Customer"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "whf", "items", "query-folder"), {
    id: "query-folder", name: "Warehouse"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "whs", "items", "query-whs"), {
    id: "query-whs", fid: "query-folder", name: "Fabric", num: "01", m: "10"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "invg", "items", "query-group"), {
    id: "query-group", name: "بالمن"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "inv", "items", "query-inv"), {
    id: "query-inv", gid: "query-group", name: "بالمن 1", m: "10"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "jobs", "items", "query-job"), {
    id: "query-job", payload: JSON.stringify({
      id: "query-job", head: { name: "Customer" }, rooms: [], kind: "curtain", saved: true, updated: 1
    })
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "sales", "items", "query-sale"), {
    id: "query-sale", no: "Q-1", ts: 1
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "inventory", "items", "query-material"), {
    id: "query-material", name: "Fabric"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "movements", "items", "query-movement"), {
    id: "query-movement", mid: "query-material", t: "in", q: "10"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "customerAccounts", "items", "query-customer"), {
    id: "query-customer", customerKey: "key-1", name: "Customer"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "fabs", "items", "query-fab"), {
    id: "query-fab", cust: "Customer", phone: "555", date: "2026-12-25"
  });
  await setDoc(doc(managerDb, "stores", STORE, "employeeViews", "fabs", "items", "query-fab", "items", "item-000000"), {
    name: "Velvet", num: "2", meters: "7"
  });
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "employeeViews", "fabs", "items", "query-fab", "items", "item-leak"), {
    name: "Velvet", num: "2", meters: "7", price: "99"
  }));
  const employeeDb = db(EMPLOYEE, "staff@example.com");
  for (const name of ["cats", "whf", "whs", "invg", "inv", "stkg"]) {
    await assertSucceeds(getDocs(collection(employeeDb, "stores", STORE, "employeeViews", name, "items")));
  }
  for (const name of ["cats", "whf", "whs", "invg", "inv"]) {
    await assertSucceeds(getDocs(collection(employeeDb, "stores", STORE, "employeeViews", name, "items")));
  }
  await assertSucceeds(getDoc(doc(employeeDb, "stores", STORE, "employeeViews", "jobs", "items", "query-job")));
  await assertSucceeds(getDocs(collection(employeeDb, "stores", STORE, "employeeViews", "jobs", "items")));
  await assertSucceeds(getDocs(collection(employeeDb, "stores", STORE, "employeeViews", "sales", "items")));
  await assertSucceeds(getDocs(collection(employeeDb, "stores", STORE, "employeeViews", "inventory", "items")));
  await assertSucceeds(getDocs(collection(employeeDb, "stores", STORE, "employeeViews", "movements", "items")));
  await assertSucceeds(getDocs(collection(employeeDb, "stores", STORE, "employeeViews", "customerAccounts", "items")));
  await assertSucceeds(getDocs(collection(employeeDb, "stores", STORE, "employeeViews", "fabs", "items", "query-fab", "items")));
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "employeeViews", "sales", "items", "leaks-payment"), {
    id: "leaks-payment", no: "P-1", ts: 1, paid: "500"
  }));
  await assertFails(getDocs(collection(employeeDb, "stores", STORE, "sales")));
  await assertFails(getDocs(collection(employeeDb, "stores", STORE, "inventory")));
  await assertFails(getDocs(collection(employeeDb, "stores", STORE, "movements")));
  await assertFails(getDocs(collection(employeeDb, "stores", STORE, "customerAccounts")));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "employeeViews", "inv", "items", "employee-forged"), {
    id: "employee-forged", gid: "group-1", name: "Material", m: "10"
  }));
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "employeeViews", "inv", "items", "manager-leak"), {
    id: "manager-leak", gid: "group-1", name: "Material", m: "10", buy: "5"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "employeeViews", "inv", "items", "employee-forged"), {
    id: "employee-forged", gid: "group-1", name: "Material", m: "10"
  }));
  await assertFails(setDoc(doc(managerDb, "stores", STORE, "employeeViews", "inv", "items", "manager-leak"), {
    id: "manager-leak", gid: "group-1", name: "Material", m: "10", buy: "5"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "employeeViews", "jobs", "items", "forged-job"), {
    id: "forged-job", payload: "{}"
  }));
  await assertFails(setDoc(doc(employeeDb, "stores", STORE, "employeeViews", "sales", "items", "forged"), {
    id: "forged", no: "Q-2", ts: 2, profit: "999"
  }));
});


test("legacy verified owner can access only their own UID-scoped store without a member record", async () => {
  const legacyOwner = db("legacy-owner", "legacy@example.com");
  await assertSucceeds(setDoc(doc(legacyOwner, "stores", "legacy-owner", "sales", "legacy-sale"), {
    id: "legacy-sale", no: "L-1", ts: 1
  }));
  await assertSucceeds(getDoc(doc(legacyOwner, "stores", "legacy-owner", "sales", "legacy-sale")));
  await assertFails(getDoc(doc(legacyOwner, "stores", STORE, "sales", "sale-1")));
  await assertFails(setDoc(doc(legacyOwner, "stores", STORE, "sales", "forbidden-sale"), {
    id: "forbidden-sale", no: "F-1", ts: 2
  }));
  // An explicit inactive membership disables the legacy fallback.
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "stores", "legacy-owner", "members", "legacy-owner"), {
      uid: "legacy-owner", email: "legacy@example.com", role: "manager", active: false
    });
  });
  await assertFails(getDoc(doc(legacyOwner, "stores", "legacy-owner", "sales", "legacy-sale")));
});
