const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} = require("@firebase/rules-unit-testing");
const {
  doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  query, where, serverTimestamp
} = require("firebase/firestore");

// These tests use an isolated demo project and never contact production Firebase.
const PROJECT_ID = "demo-khushfa-employee-requests";
let env;

const validRequest = (requestId, createdBy, overrides = {}) => ({
  requestId,
  kind: "retail",
  createdAt: 1798262400000,
  customerName: "Walk-in",
  createdBy,
  status: "pending",
  lines: [
    { materialId: "fabric-1", rollId: "roll-1", quantity: 3, salePrice: 12.5 }
  ],
  ...overrides
});

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(
        path.join(__dirname, "..", "security", "firestore.employee-requests.rules"),
        "utf8"
      )
    }
  });

  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "workspaces/ws1/members/owner1"), {
      role: "owner", active: true
    });
    await setDoc(doc(db, "workspaces/ws1/members/employee1"), {
      role: "employee", active: true
    });
    await setDoc(doc(db, "workspaces/ws1/members/employee2"), {
      role: "employee", active: true
    });
    await setDoc(doc(db, "workspaces/ws1/members/disabled1"), {
      role: "employee", active: false
    });
    await setDoc(doc(db, "workspaces/ws1/saleRequests/own-request-01"),
      validRequest("own-request-01", "employee1"));
    await setDoc(doc(db, "workspaces/ws1/saleRequests/other-request-01"),
      validRequest("other-request-01", "employee2"));
    await setDoc(doc(db, "workspaces/ws1/saleRequests/approve-blocked-01"),
      validRequest("approve-blocked-01", "employee1"));
    await setDoc(doc(db, "users/owner1/sal/private-sale"), {
      d: JSON.stringify({ total: 100, cost: 60, profit: 40 })
    });
  });
});

test.after(async () => {
  if (env) await env.cleanup();
});

test("active employee can create a constrained sale request; owner can review it", async () => {
  const employeeDb = env.authenticatedContext("employee1").firestore();
  const ownerDb = env.authenticatedContext("owner1").firestore();
  const requestId = "new-request-01";
  const ref = doc(employeeDb, "workspaces/ws1/saleRequests", requestId);

  await assertSucceeds(setDoc(ref, validRequest(requestId, "employee1")));
  const saved = await getDoc(doc(ownerDb, "workspaces/ws1/saleRequests", requestId));
  assert.equal(saved.data().status, "pending");
  assert.equal(saved.data().createdBy, "employee1");
});

test("request rejects private financial fields and unknown top-level keys", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  for (const field of ["buyPrice", "cost", "profit", "margin", "invoiceNumber", "ownerUid"]) {
    const payload = validRequest("private-" + field, "employee1", { [field]: 100 });
    await assertFails(setDoc(
      doc(db, "workspaces/ws1/saleRequests", payload.requestId),
      payload
    ));
  }
});

test("request rejects extra line fields, invalid quantities, and malformed lines", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const badPayloads = [
    validRequest("line-cost-001", "employee1", {
      lines: [{ materialId: "m1", rollId: "r1", quantity: 2, salePrice: 10, buyPrice: 3 }]
    }),
    validRequest("line-zero-001", "employee1", {
      lines: [{ materialId: "m1", rollId: "r1", quantity: 0, salePrice: 10 }]
    }),
    validRequest("line-negative-1", "employee1", {
      lines: [{ materialId: "m1", rollId: "r1", quantity: 2, salePrice: -1 }]
    }),
    validRequest("line-missing-01", "employee1", {
      lines: [{ materialId: "m1", quantity: 2, salePrice: 10 }]
    }),
    validRequest("line-empty-001", "employee1", { lines: [] })
  ];

  for (const payload of badPayloads) {
    await assertFails(setDoc(
      doc(db, "workspaces/ws1/saleRequests", payload.requestId),
      payload
    ));
  }
});

test("request rejects more than twenty lines", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const requestId = "too-many-lines";
  const payload = validRequest(requestId, "employee1", {
    lines: Array.from({ length: 21 }, (_, i) => ({
      materialId: "m" + i, rollId: "r" + i, quantity: 1, salePrice: 1
    }))
  });
  await assertFails(setDoc(doc(db, "workspaces/ws1/saleRequests", requestId), payload));
});

test("employee can read only own requests and must constrain list queries", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertSucceeds(getDoc(doc(db, "workspaces/ws1/saleRequests/own-request-01")));
  await assertFails(getDoc(doc(db, "workspaces/ws1/saleRequests/other-request-01")));

  const ownQuery = query(
    collection(db, "workspaces/ws1/saleRequests"),
    where("createdBy", "==", "employee1")
  );
  await assertSucceeds(getDocs(ownQuery));
  await assertFails(getDocs(collection(db, "workspaces/ws1/saleRequests")));
});

test("employee cannot edit or delete a submitted request", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  const ref = doc(db, "workspaces/ws1/saleRequests/own-request-01");
  await assertFails(updateDoc(ref, { status: "approved" }));
  await assertFails(updateDoc(ref, { customerName: "Changed" }));
  await assertFails(deleteDoc(ref));
});

test("manager may reject a pending request but cannot approve without transaction integration", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  const ref = doc(db, "workspaces/ws1/saleRequests/own-request-01");
  await assertSucceeds(updateDoc(ref, {
    status: "rejected",
    reviewedBy: "owner1",
    reviewedAt: serverTimestamp(),
    managerNote: "Please check the roll selection."
  }));
  const approvalRef = doc(db, "workspaces/ws1/saleRequests/approve-blocked-01");
  await assertFails(updateDoc(approvalRef, {
    status: "approved",
    reviewedBy: "owner1",
    reviewedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(approvalRef, { customerName: "Tampered" }));
  await assertFails(deleteDoc(ref));
});

test("owner can provision and disable employee memberships but cannot grant owner role", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  const ref = doc(db, "workspaces/ws1/members/new-employee");
  await assertSucceeds(setDoc(ref, {
    role: "employee",
    active: true,
    email: "staff@example.com",
    createdAt: serverTimestamp(),
    createdBy: "owner1"
  }));
  await assertSucceeds(updateDoc(ref, {
    active: false,
    updatedAt: serverTimestamp(),
    updatedBy: "owner1"
  }));
  await assertFails(updateDoc(ref, {
    role: "owner",
    active: true,
    updatedAt: serverTimestamp(),
    updatedBy: "owner1"
  }));
  await assertFails(deleteDoc(ref));
  await assertFails(setDoc(doc(db, "workspaces/ws1/members/owner1"), {
    role: "owner",
    active: true,
    email: "owner@example.com",
    createdAt: serverTimestamp(),
    createdBy: "owner1"
  }));
});

test("employees cannot create or change membership records", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(setDoc(doc(db, "workspaces/ws1/members/forged"), {
    role: "owner", active: true, email: "fake@example.com",
    createdAt: serverTimestamp(), createdBy: "employee1"
  }));
  await assertFails(updateDoc(doc(db, "workspaces/ws1/members/employee1"), {
    active: false, updatedAt: serverTimestamp(), updatedBy: "employee1"
  }));
});

test("disabled employees, unrelated users, and unauthenticated users cannot submit", async () => {
  const payload = validRequest("disabled-request", "disabled1");
  const disabledDb = env.authenticatedContext("disabled1").firestore();
  await assertFails(setDoc(
    doc(disabledDb, "workspaces/ws1/saleRequests", payload.requestId),
    payload
  ));

  const unrelatedDb = env.authenticatedContext("stranger").firestore();
  await assertFails(getDoc(doc(unrelatedDb, "workspaces/ws1/saleRequests/own-request-01")));

  const anonymousDb = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anonymousDb, "workspaces/ws1/saleRequests/own-request-01")));
  await assertFails(setDoc(
    doc(anonymousDb, "workspaces/ws1/saleRequests/anon-request-01"),
    validRequest("anon-request-01", "anonymous")
  ));
});

test("employee cannot read or write owner legacy finance or canonical workspace sales/stock", async () => {
  const db = env.authenticatedContext("employee1").firestore();
  await assertFails(getDoc(doc(db, "users/owner1/sal/private-sale")));
  await assertFails(setDoc(doc(db, "users/owner1/sal/forged-sale"), { d: "{}" }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/sales/forged-sale"), { total: 1 }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/inventory/item1"), { name: "tamper" }));
  await assertFails(setDoc(doc(db, "workspaces/ws1/stockEvents/event1"), { quantity: -1 }));
});

test("owner retains access to their own legacy data and all workspace requests", async () => {
  const db = env.authenticatedContext("owner1").firestore();
  await assertSucceeds(getDoc(doc(db, "users/owner1/sal/private-sale")));
  await assertSucceeds(getDocs(collection(db, "workspaces/ws1/saleRequests")));
});


test("measurement snapshots are owner-only, append-only, and isolated by workspace", async () => {
  const ownerDb = env.authenticatedContext("owner1").firestore();
  const employeeDb = env.authenticatedContext("employee1").firestore();
  const unrelatedDb = env.authenticatedContext("stranger").firestore();
  const record = {
    recordId: "curtain-record-01",
    ownerUid: "owner1",
    type: "curtain",
    title: "حساب غرفة الجلوس",
    payload: { rooms: [{ name: "الجلوس", wins: [{ w: "200", h: "250" }] }] },
    result: { total: 116.5, windowCount: 1 },
    schemaVersion: 1,
    createdAt: new Date(),
    updatedAt: new Date()
  };
  const ref = doc(ownerDb, "workspaces/ws1/measurementRecords", record.recordId);
  await assertSucceeds(setDoc(ref, record));
  await assertSucceeds(getDoc(ref));
  await assertSucceeds(getDocs(collection(ownerDb, "workspaces/ws1/measurementRecords")));
  await assertFails(getDoc(doc(employeeDb, "workspaces/ws1/measurementRecords", record.recordId)));
  await assertFails(getDocs(collection(employeeDb, "workspaces/ws1/measurementRecords")));
  await assertFails(getDoc(doc(unrelatedDb, "workspaces/ws1/measurementRecords", record.recordId)));
  await assertFails(setDoc(doc(employeeDb, "workspaces/ws1/measurementRecords/forged-record"), {
    ...record, recordId: "forged-record", ownerUid: "employee1"
  }));
  await assertFails(updateDoc(ref, { title: "تغيير غير مسموح" }));
  await assertFails(deleteDoc(ref));
  await assertFails(setDoc(doc(ownerDb, "workspaces/ws1/measurementRecords/bad-type"), {
    ...record, recordId: "bad-type", type: "inventory"
  }));
  await assertFails(setDoc(doc(ownerDb, "workspaces/ws1/measurementRecords/bad-owner"), {
    ...record, recordId: "bad-owner", ownerUid: "employee1"
  }));
});

