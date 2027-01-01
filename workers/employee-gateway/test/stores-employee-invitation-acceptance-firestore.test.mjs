"use strict";
import test from "node:test";
import assert from "node:assert/strict";
import { createStoresEmployeeInvitationAcceptanceService } from "../src/stores-employee-invitation-acceptance-firestore.mjs";

function harness(invite) {
  const docs = new Map([
    ["stores/store-1/invites/invite-1", invite]
  ]);
  let writes = [];
  const api = {
    doc(_db, ...parts) { return { path: parts.join("/") }; },
    async getDoc(ref) { return { exists: () => docs.has(ref.path), data: () => docs.get(ref.path) }; },
    serverTimestamp() { return { serverTimestamp: true }; },
    writeBatch() {
      const staged = [];
      return {
        update(ref, data) { staged.push({ kind: "update", path: ref.path, data }); },
        set(ref, data) { staged.push({ kind: "set", path: ref.path, data }); },
        async commit() {
          writes = staged;
          for (const item of staged) {
            if (item.kind === "update") docs.set(item.path, { ...docs.get(item.path), ...item.data });
            else docs.set(item.path, item.data);
          }
        }
      };
    }
  };
  return { api, db: {}, docs, get writes() { return writes; } };
}
const user = { uid: "employee-1", email: "Staff@Example.com", emailVerified: true };
const liveInvite = {
  email: "staff@example.com", role: "employee", status: "pending",
  expiresAt: { seconds: 2000 }
};

test("accepts a live matching invite atomically with membership and user locator", async () => {
  const h = harness(liveInvite);
  const service = createStoresEmployeeInvitationAcceptanceService(h.api, h.db, user, { now: () => 1000000 });
  const result = await service.acceptInvite({ storeId: "store-1", inviteId: "invite-1" });
  assert.equal(result.uid, user.uid);
  assert.equal(h.writes.length, 3);
  assert.deepEqual(h.writes.map(x => x.kind), ["update", "set", "set"]);
  assert.equal(h.docs.get("stores/store-1/invites/invite-1").status, "accepted");
  assert.equal(h.docs.get("stores/store-1/invites/invite-1").acceptedBy, user.uid);
  assert.deepEqual(h.docs.get("stores/store-1/members/employee-1"), {
    uid: user.uid, email: "staff@example.com", role: "employee", active: true,
    inviteId: "invite-1", createdAt: { serverTimestamp: true }
  });
  assert.equal(h.docs.get("users/employee-1/storeAccess/current").storeId, "store-1");
});

test("rejects unverified users, email mismatch, expired and non-pending invites without writes", async () => {
  assert.throws(() => createStoresEmployeeInvitationAcceptanceService({}, {}, { ...user, emailVerified: false }),
    /verified_employee_account_required/);
  for (const invite of [
    { ...liveInvite, email: "other@example.com" },
    { ...liveInvite, status: "revoked" },
    { ...liveInvite, expiresAt: { seconds: 10 } }
  ]) {
    const h = harness(invite);
    const service = createStoresEmployeeInvitationAcceptanceService(h.api, h.db, user, { now: () => 1000000 });
    await assert.rejects(service.acceptInvite({ storeId: "store-1", inviteId: "invite-1" }));
    assert.equal(h.writes.length, 0);
  }
});
