"use strict";
import test from "node:test";
import assert from "node:assert/strict";
import { createStoresEmployeeInvitationService } from "../src/stores-employee-invitation-firestore.mjs";

function harness() {
  const docs = new Map();
  let nextId = 0;
  const calls = [];
  const api = {
    collection(_db, ...parts) { return { path: parts.join("/") }; },
    doc(parent, ...parts) {
      if (parts.length) return { path: [...(parent?.path ? parent.path.split("/") : []), ...parts].join("/") };
      return { path: parent.path + "/invite-" + (++nextId), id: "invite-" + nextId };
    },
    Timestamp: { fromDate(date) { return { seconds: Math.floor(date.getTime() / 1000), date }; } },
    serverTimestamp() { return { serverTimestamp: true }; },
    async setDoc(ref, data) { calls.push(["set", ref.path, data]); docs.set(ref.path, structuredClone(data)); },
    async updateDoc(ref, data) {
      calls.push(["update", ref.path, data]);
      if (!docs.has(ref.path)) throw Object.assign(new Error("not-found"), { code: "not-found" });
      docs.set(ref.path, { ...docs.get(ref.path), ...structuredClone(data) });
    },
    async getDocs(ref) {
      const prefix = ref.path + "/";
      return { docs: [...docs.entries()].filter(([path]) => path.startsWith(prefix)).map(([path, data]) => ({
        id: path.slice(prefix.length), data: () => structuredClone(data)
      })) };
    }
  };
  return { api, db: {}, docs, calls };
}
const manager = { uid: "manager-1", storeId: "store-1", role: "manager", email: "manager@example.test", emailVerified: true };

test("creates a pending employee invitation with normalized email and bounded expiry", async () => {
  const h = harness();
  const service = createStoresEmployeeInvitationService(h.api, h.db, manager, { now: () => 1000000 });
  const result = await service.createInvite({ email: " Staff@Example.com ", expiresInDays: 14 });
  assert.equal(result.inviteId, "invite-1");
  assert.equal(result.email, "Staff@Example.com");
  assert.equal(result.status, "pending");
  const stored = h.docs.get("stores/store-1/invites/invite-1");
  assert.equal(stored.role, "employee");
  assert.equal(stored.status, "pending");
  assert.equal(stored.createdBy, manager.uid);
  assert.equal(stored.expiresAt.seconds, Math.floor((1000000 + 14 * 86400000) / 1000));
});

test("rejects malformed email and expiry outside production rule bounds", async () => {
  const h = harness();
  const service = createStoresEmployeeInvitationService(h.api, h.db, manager);
  await assert.rejects(service.createInvite({ email: "not-an-email" }), /invalid_employee_email/);
  await assert.rejects(service.createInvite({ email: "a@b.com", expiresInDays: 31 }), /invalid_invite_expiry_days/);
  await assert.rejects(service.createInvite({ email: "a@b.com", expiresInDays: 0 }), /invalid_invite_expiry_days/);
  assert.equal(h.calls.length, 0);
});

test("lists invitation status and revokes only by status update fields", async () => {
  const h = harness();
  const service = createStoresEmployeeInvitationService(h.api, h.db, manager);
  const created = await service.createInvite({ email: "staff@example.com" });
  const listed = await service.listInvites();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].inviteId, created.inviteId);
  assert.equal(listed[0].email, "staff@example.com");
  const result = await service.revokeInvite({ inviteId: created.inviteId });
  assert.deepEqual(result, { inviteId: created.inviteId, status: "revoked" });
  const update = h.calls.find(call => call[0] === "update");
  assert.deepEqual(Object.keys(update[2]).sort(), ["revokedAt", "status"]);
  assert.equal(update[2].status, "revoked");
});

test("requires a verified manager session", () => {
  const h = harness();
  assert.throws(() => createStoresEmployeeInvitationService(h.api, h.db, { ...manager, emailVerified: false }),
    /verified_active_store_manager_required/);
  assert.throws(() => createStoresEmployeeInvitationService(h.api, h.db, { ...manager, role: "employee" }),
    /verified_active_store_manager_required/);
});
