import test from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { createRollStockFirestore, rollBalanceDocumentId } from "../src/roll-stock-firestore.mjs";

const PROJECT_ID = "demo-khushfa-employee-requests";
const WORKSPACE = "owner-ledger-test";
let env;
let ownerDb;
let employeeDb;
let ownerApi;

test.before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT_ID });
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "workspaces", WORKSPACE, "members", WORKSPACE), {
      role: "owner", active: true
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "members", "employee-1"), {
      role: "employee", active: true
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1")), {
      materialId: "mat-1", rollId: "roll-1", available: 20, revision: 3,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "seed"
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2")), {
      materialId: "mat-1", rollId: "roll-2", available: 5, revision: 8,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "seed"
    });
  });
  ownerDb = env.authenticatedContext(WORKSPACE).firestore();
  employeeDb = env.authenticatedContext("employee-1").firestore();
  ownerApi = await import("firebase/firestore");
});

test.beforeEach(async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1")), {
      materialId: "mat-1", rollId: "roll-1", available: 20, revision: 3,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "seed"
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2")), {
      materialId: "mat-1", rollId: "roll-2", available: 5, revision: 8,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "seed"
    });
  });
});
test.after(async () => { if (env) await env.cleanup(); });

function service() {
  return createRollStockFirestore(ownerApi, ownerDb, {
    uid: WORKSPACE, workspaceId: WORKSPACE, role: "owner"
  });
}

test("manual inbound movement creates a new roll balance and movement atomically", async () => {
  const result = await service().postMovement({
    movementId: "manual-in-new-roll", materialId: "mat-new-in", rollId: "roll-new-in",
    type: "in", quantity: 14.5, reason: "manual new roll"
  });
  assert.equal(result.available, 14.5);
  assert.equal(result.revision, 1);
  const [balance, movement] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-new-in", "roll-new-in"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "manual-in-new-roll"))
  ]);
  assert.equal(balance.data().available, 14.5);
  assert.equal(balance.data().revision, 1);
  assert.equal(balance.data().lastMovementId, "manual-in-new-roll");
  assert.equal(movement.data().previousAvailable, 0);
  assert.equal(movement.data().nextAvailable, 14.5);
  assert.equal(movement.data().type, "in");
});

test("manual inbound movement cannot duplicate its operation identifier", async () => {
  const svc = service();
  await svc.postMovement({
    movementId: "manual-in-duplicate-id", materialId: "mat-duplicate-in", rollId: "roll-duplicate-in",
    type: "in", quantity: 5, reason: "first receipt"
  });
  await assert.rejects(svc.postMovement({
    movementId: "manual-in-duplicate-id", materialId: "mat-duplicate-in", rollId: "roll-duplicate-in",
    type: "in", quantity: 5, reason: "duplicate receipt"
  }), error => error.code === "stock_movement_already_exists");
  const balance = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-duplicate-in", "roll-duplicate-in")));
  assert.equal(balance.data().available, 5);
  assert.equal(balance.data().revision, 1);
});

test("manual inbound atomically mirrors stock material and movement legacy records", async () => {
  const material = {
    id: "mat-atomic-in", name: "بالمن", buy: "3.5",
    rolls: [{ id: "roll-atomic-in", name: "رول 1", open: "0", warehouse: "2", buy: "3.5" }]
  };
  await setDoc(doc(ownerDb, "users", WORKSPACE, "stk", material.id), {
    u: 10, del: false, d: JSON.stringify({ id: material.id, name: "بالمن", rolls: [] })
  });
  const movement = {
    id: "manual-in-atomic-mirror", mid: material.id, rid: "roll-atomic-in",
    t: "in", q: "9.5", ts: 100, d: "2026-12-27", note: "وارد — رول جديد"
  };
  const result = await service().postMovement({
    movementId: movement.id, materialId: material.id, rollId: "roll-atomic-in",
    type: "in", quantity: 9.5, reason: movement.note,
    legacyWrite: { collection: "mov", id: movement.id, record: movement, expectedU: null },
    legacyStockWrite: { collection: "stk", id: material.id, record: material, expectedU: 10 }
  });
  const [balance, ledgerMovement, stockDoc, movementDoc] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(material.id, "roll-atomic-in"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", movement.id)),
    getDoc(doc(ownerDb, "users", WORKSPACE, "stk", material.id)),
    getDoc(doc(ownerDb, "users", WORKSPACE, "mov", movement.id))
  ]);
  assert.equal(balance.data().available, 9.5);
  assert.equal(ledgerMovement.data().nextAvailable, 9.5);
  assert.equal(JSON.parse(stockDoc.data().d).rolls[0].id, "roll-atomic-in");
  assert.equal(JSON.parse(movementDoc.data().d).id, movement.id);
  assert.equal(stockDoc.data().u, result.legacyStamp);
  assert.equal(movementDoc.data().u, result.legacyStamp);
});

test("legacy stock version conflict blocks inbound balance and both legacy mirrors", async () => {
  const material = {
    id: "mat-in-conflict", name: "بالمن",
    rolls: [{ id: "roll-in-conflict", name: "رول 1", open: "0", warehouse: "1", buy: "2" }]
  };
  await setDoc(doc(ownerDb, "users", WORKSPACE, "stk", material.id), {
    u: 22, del: false, d: JSON.stringify({ id: material.id, rolls: [] })
  });
  const movement = {
    id: "manual-in-conflict", mid: material.id, rid: "roll-in-conflict",
    t: "in", q: "4", ts: 101, d: "2026-12-27", note: "inbound"
  };
  await assert.rejects(service().postMovement({
    movementId: movement.id, materialId: material.id, rollId: "roll-in-conflict",
    type: "in", quantity: 4, reason: "inbound",
    legacyWrite: { collection: "mov", id: movement.id, record: movement, expectedU: null },
    legacyStockWrite: { collection: "stk", id: material.id, record: material, expectedU: 21 }
  }), error => error.code === "legacy_movement_sync_conflict");
  const [balance, ledgerMovement, stockDoc, movementDoc] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(material.id, "roll-in-conflict"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", movement.id)),
    getDoc(doc(ownerDb, "users", WORKSPACE, "stk", material.id)),
    getDoc(doc(ownerDb, "users", WORKSPACE, "mov", movement.id))
  ]);
  assert.equal(balance.exists(), false);
  assert.equal(ledgerMovement.exists(), false);
  assert.equal(stockDoc.data().u, 22);
  assert.equal(movementDoc.exists(), false);
});

test("owner movement atomically updates balance and appends immutable movement", async () => {
  const result = await service().postMovement({
    movementId: "movement-in-001", materialId: "mat-1", rollId: "roll-1",
    type: "in", quantity: 4, reason: "supplier receipt"
  });
  assert.equal(result.available, 24);
  assert.equal(result.revision, 4);
  const balance = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1")));
  const movement = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "movement-in-001"));
  assert.equal(balance.data().available, 24);
  assert.equal(balance.data().revision, 4);
  assert.equal(movement.data().nextAvailable, 24);
  assert.equal(movement.data().actorUid, WORKSPACE);
  await assertFails(updateDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "movement-in-001"), { reason: "rewritten" }));
});

test("sale invoice and all roll deductions commit atomically", async () => {
  const result = await service().postSale({
    saleId: "sale-atomic-001",
    lines: [
      { materialId: "mat-1", rollId: "roll-1", quantity: 3 },
      { materialId: "mat-1", rollId: "roll-1", quantity: 2 },
      { materialId: "mat-1", rollId: "roll-2", quantity: 1 }
    ]
  });
  assert.equal(result.balances.length, 2);
  const [source, target, sale] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", "sale-atomic-001"))
  ]);
  assert.equal(source.data().available, 15);
  assert.equal(target.data().available, 4);
  assert.equal(source.data().revision, 4);
  assert.equal(target.data().revision, 9);
  assert.equal(sale.data().lines.length, 3);
  assert.equal(sale.data().movementIds.length, 2);
  for (const movementId of sale.data().movementIds) {
    const movement = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", movementId));
    assert.equal(movement.data().type, "out");
    assert.equal(movement.data().reason, "sale-invoice");
  }
  await assertFails(updateDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", "sale-atomic-001"), { note: "rewrite" }));
});



test("sale creation atomically mirrors the legacy invoice with roll deductions", async () => {
  const invoice = {
    id: "sale-legacy-atomic", no: 41, cust: "Customer A", void: false,
    lines: [{ mid: "mat-1", rid: "roll-1", q: "3", p: "12", c: "4" }]
  };
  const result = await service().postSale({
    saleId: invoice.id,
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 3 }],
    legacyWrite: { collection: "sal", id: invoice.id, record: invoice, expectedU: null }
  });
  assert.equal(typeof result.legacyStamp, "number");
  const [balance, mirror] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "users", WORKSPACE, "sal", invoice.id))
  ]);
  assert.equal(balance.data().available, 17);
  assert.deepEqual(JSON.parse(mirror.data().d), invoice);
  assert.equal(mirror.data().u, result.legacyStamp);
});

test("sale creation rejects a legacy invoice whose stock lines differ from the atomic deduction", async () => {
  const invoice = { id: "sale-legacy-line-mismatch", void: false,
    lines: [{ mid: "mat-1", rid: "roll-1", q: "2" }] };
  await assert.rejects(service().postSale({
    saleId: invoice.id,
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 3 }],
    legacyWrite: { collection: "sal", id: invoice.id, record: invoice, expectedU: null }
  }), error => error.code === "legacy_sale_stock_lines_mismatch");
  const [balance, sale, mirror] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", invoice.id)),
    getDoc(doc(ownerDb, "users", WORKSPACE, "sal", invoice.id))
  ]);
  assert.equal(balance.data().available, 20);
  assert.equal(sale.exists(), false);
  assert.equal(mirror.exists(), false);
});

test("sale invoice mirror conflict prevents canonical invoice and stock deduction", async () => {
  const invoice = { id: "sale-legacy-conflict", lines: [{ mid: "mat-1", rid: "roll-1", q: "2" }] };
  await setDoc(doc(ownerDb, "users", WORKSPACE, "sal", invoice.id), {
    u: 50, del: false, d: JSON.stringify({ id: invoice.id, lines: [] })
  });
  await assert.rejects(service().postSale({
    saleId: invoice.id,
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 2 }],
    legacyWrite: { collection: "sal", id: invoice.id, record: invoice, expectedU: 40 }
  }), error => error.code === "legacy_sale_sync_conflict");
  const [balance, sale] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", invoice.id))
  ]);
  assert.equal(balance.data().available, 20);
  assert.equal(sale.exists(), false);
});

test("sale void and restore atomically update the legacy invoice mirror", async () => {
  const invoice = { id: "sale-state-legacy", no: 42, void: false,
    lines: [{ mid: "mat-1", rid: "roll-1", q: "4" }] };
  const svc = service();
  await svc.postSale({
    saleId: invoice.id,
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 4 }],
    legacyWrite: { collection: "sal", id: invoice.id, record: invoice, expectedU: null }
  });
  const voidInvoice = { ...invoice, void: true };
  const voided = await svc.changeSaleState({
    saleId: invoice.id, changeId: "sale-state-legacy-void", action: "void",
    legacyWrite: { collection: "sal", id: invoice.id, record: voidInvoice, expectedU: voidedBaseline(await getDoc(doc(ownerDb, "users", WORKSPACE, "sal", invoice.id))) }
  });
  assert.equal(typeof voided.legacyStamp, "number");
  const activeInvoice = { ...invoice, void: false };
  const restored = await svc.changeSaleState({
    saleId: invoice.id, changeId: "sale-state-legacy-restore", action: "restore",
    legacyWrite: { collection: "sal", id: invoice.id, record: activeInvoice, expectedU: voided.legacyStamp }
  });
  assert.equal(restored.state, "active");
  const [balance, mirror] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "users", WORKSPACE, "sal", invoice.id))
  ]);
  assert.equal(balance.data().available, 16);
  assert.deepEqual(JSON.parse(mirror.data().d), activeInvoice);
});

test("sale state transition rejects a legacy invoice that does not match the stored sale", async () => {
  const invoice = { id: "sale-state-line-mismatch", void: false,
    lines: [{ mid: "mat-1", rid: "roll-1", q: "4" }] };
  const svc = service();
  await svc.postSale({
    saleId: invoice.id,
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 4 }],
    legacyWrite: { collection: "sal", id: invoice.id, record: invoice, expectedU: null }
  });
  const mismatchedVoid = { ...invoice, void: true, lines: [{ mid: "mat-1", rid: "roll-1", q: "3" }] };
  const mirrorBefore = await getDoc(doc(ownerDb, "users", WORKSPACE, "sal", invoice.id));
  await assert.rejects(svc.changeSaleState({
    saleId: invoice.id, changeId: "sale-state-line-mismatch-void", action: "void",
    legacyWrite: { collection: "sal", id: invoice.id, record: mismatchedVoid, expectedU: mirrorBefore.data().u }
  }), error => error.code === "legacy_sale_stock_lines_mismatch");
  const [balance, state, mirrorAfter] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStates", invoice.id)),
    getDoc(doc(ownerDb, "users", WORKSPACE, "sal", invoice.id))
  ]);
  assert.equal(balance.data().available, 16);
  assert.equal(state.data().state, "active");
  assert.deepEqual(mirrorAfter.data(), mirrorBefore.data());
});

test("legacy sale price edit can sync without changing canonical stock", async () => {
  const invoice = { id: "sale-price-mirror", lines: [{ mid: "mat-1", rid: "roll-1", q: "2", p: "15" }] };
  const result = await service().syncLegacySale({
    saleId: invoice.id,
    legacyWrite: { collection: "sal", id: invoice.id, record: invoice, expectedU: null }
  });
  const balance = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1")));
  const mirror = await getDoc(doc(ownerDb, "users", WORKSPACE, "sal", invoice.id));
  assert.equal(balance.data().available, 20);
  assert.deepEqual(JSON.parse(mirror.data().d), invoice);
  assert.equal(mirror.data().u, result.legacyStamp);
});

function voidedBaseline(snapshot) {
  return snapshot.exists() ? snapshot.data().u : null;
}

test("owner metadata edit atomically mirrors a stock material without changing roll balances", async () => {
  const before = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1")));
  const record = {
    id: "mat-metadata-edit", name: "بالمن 1", buy: "4.25",
    rolls: [{ id: "roll-metadata-edit", name: "رول 1", open: "0", warehouse: "2", buy: "4.25" }]
  };
  const result = await service().syncLegacyStock({ id: record.id, record, expectedU: null });
  const mirror = await getDoc(doc(ownerDb, "users", WORKSPACE, "stk", record.id));
  const after = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1")));
  assert.deepEqual(JSON.parse(mirror.data().d), record);
  assert.equal(mirror.data().u, result.legacyStamp);
  assert.equal(after.data().available, before.data().available);
  assert.equal(after.data().revision, before.data().revision);
});

test("whole-roll warehouse transfer preserves roll identity and quantity with an immutable audit movement", async () => {
  const material = {
    id: "mat-1", name: "بالمن 1",
    rolls: [{ id: "roll-1", name: "رول 1", open: "0", warehouse: "2", buy: "4" }]
  };
  await setDoc(doc(ownerDb, "users", WORKSPACE, "stk", material.id), {
    u: 20, del: false, d: JSON.stringify({ ...material, rolls: [{ ...material.rolls[0], warehouse: "1" }] })
  });
  const result = await service().moveRollWarehouse({
    materialId: material.id, rollId: "roll-1", fromWarehouse: "1", toWarehouse: "2",
    operationId: "whole-roll-move-001", record: material, expectedU: 20
  });
  const [balance, movement, mirror] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "warehouse_whole-roll-move-001")),
    getDoc(doc(ownerDb, "users", WORKSPACE, "stk", material.id))
  ]);
  assert.equal(result.available, 20);
  assert.equal(balance.data().available, 20);
  assert.equal(balance.data().revision, 4);
  assert.equal(movement.data().type, "warehouse");
  assert.equal(movement.data().quantity, 0);
  assert.equal(movement.data().fromWarehouse, "1");
  assert.equal(movement.data().toWarehouse, "2");
  assert.equal(JSON.parse(mirror.data().d).rolls[0].warehouse, "2");
  await assert.rejects(service().moveRollWarehouse({
    materialId: material.id, rollId: "roll-1", fromWarehouse: "1", toWarehouse: "2",
    operationId: "whole-roll-move-001", record: material, expectedU: result.legacyStamp
  }), error => error.code === "stock_warehouse_transfer_already_exists");
});

test("stock metadata version conflict prevents overwriting a newer material record", async () => {
  const record = {
    id: "mat-metadata-conflict", name: "بالمن 2",
    rolls: [{ id: "roll-metadata-conflict", name: "رول 1", open: "0", warehouse: "1" }]
  };
  await setDoc(doc(ownerDb, "users", WORKSPACE, "stk", record.id), {
    u: 12, del: false, d: JSON.stringify({ id: record.id, rolls: [] })
  });
  await assert.rejects(service().syncLegacyStock({
    id: record.id, record, expectedU: 11
  }), error => error.code === "legacy_stock_sync_conflict");
  const mirror = await getDoc(doc(ownerDb, "users", WORKSPACE, "stk", record.id));
  assert.equal(mirror.data().u, 12);
  assert.deepEqual(JSON.parse(mirror.data().d).rolls, []);
});

test("saved sale void and restore atomically return and re-deduct original roll quantities", async () => {
  const svc = service();
  await svc.postSale({
    saleId: "sale-state-roundtrip",
    lines: [
      { materialId: "mat-1", rollId: "roll-1", quantity: 4 },
      { materialId: "mat-1", rollId: "roll-2", quantity: 2 }
    ]
  });
  const voided = await svc.changeSaleState({
    saleId: "sale-state-roundtrip", changeId: "sale-state-roundtrip-void", action: "void"
  });
  assert.equal(voided.state, "void");
  assert.equal(voided.revision, 2);
  const [roll1AfterVoid, roll2AfterVoid, stateAfterVoid, voidEvent] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStates", "sale-state-roundtrip")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStateChanges", "sale-state-roundtrip-void"))
  ]);
  assert.equal(roll1AfterVoid.data().available, 20);
  assert.equal(roll2AfterVoid.data().available, 5);
  assert.equal(stateAfterVoid.data().state, "void");
  assert.equal(voidEvent.data().action, "void");
  const restored = await svc.changeSaleState({
    saleId: "sale-state-roundtrip", changeId: "sale-state-roundtrip-restore", action: "restore"
  });
  assert.equal(restored.state, "active");
  assert.equal(restored.revision, 3);
  const [roll1AfterRestore, roll2AfterRestore, stateAfterRestore] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStates", "sale-state-roundtrip"))
  ]);
  assert.equal(roll1AfterRestore.data().available, 16);
  assert.equal(roll2AfterRestore.data().available, 3);
  assert.equal(stateAfterRestore.data().state, "active");
});

test("saved sale state transitions are idempotent and restore rejects insufficient stock", async () => {
  const svc = service();
  await svc.postSale({
    saleId: "sale-state-guard",
    lines: [{ materialId: "mat-1", rollId: "roll-2", quantity: 4 }]
  });
  await svc.changeSaleState({ saleId: "sale-state-guard", changeId: "sale-state-guard-void", action: "void" });
  await assert.rejects(
    svc.changeSaleState({ saleId: "sale-state-guard", changeId: "sale-state-guard-void-again", action: "void" }),
    error => error.code === "invalid_stock_sale_state_transition"
  );
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2")), {
      available: 2, revision: 50
    });
  });
  await assert.rejects(
    svc.changeSaleState({ saleId: "sale-state-guard", changeId: "sale-state-guard-restore", action: "restore" }),
    error => error.code === "insufficient_roll_stock"
  );
  const [balance, state, restoreEvent] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStates", "sale-state-guard")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStateChanges", "sale-state-guard-restore"))
  ]);
  assert.equal(balance.data().available, 2);
  assert.equal(state.data().state, "void");
  assert.equal(restoreEvent.exists(), false);
});

test("concurrent duplicate void requests return stock only once", async () => {
  const svc = service();
  await svc.postSale({
    saleId: "sale-state-concurrent",
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 6 }]
  });
  const results = await Promise.allSettled([
    svc.changeSaleState({ saleId: "sale-state-concurrent", changeId: "sale-state-concurrent-void-a", action: "void" }),
    svc.changeSaleState({ saleId: "sale-state-concurrent", changeId: "sale-state-concurrent-void-b", action: "void" })
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);
  const [balance, state, changes] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStates", "sale-state-concurrent")),
    Promise.all(["sale-state-concurrent-void-a", "sale-state-concurrent-void-b"].map(id =>
      getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStateChanges", id))
    ))
  ]);
  assert.equal(balance.data().available, 20);
  assert.equal(state.data().state, "void");
  assert.equal(state.data().revision, 2);
  assert.equal(changes.filter(snapshot => snapshot.exists()).length, 1);
});

test("sale state change event cannot be created without the matching atomic state transition", async () => {
  const svc = service();
  await svc.postSale({
    saleId: "sale-state-event-guard",
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 2 }]
  });
  const movementId = "forged-state-change-movement";
  await assertFails(setDoc(
    doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStateChanges", "forged-state-change"),
    {
      changeId: "forged-state-change",
      saleId: "sale-state-event-guard",
      action: "void",
      fromState: "active",
      toState: "void",
      revision: 2,
      movementIds: [movementId],
      linesByMovementId: {
        [movementId]: { materialId: "mat-1", rollId: "roll-1", quantity: 2 }
      },
      actorUid: WORKSPACE,
      createdAt: new Date()
    }
  ));
  const state = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStates", "sale-state-event-guard"));
  assert.equal(state.data().state, "active");
  assert.equal(state.data().revision, 1);
});

test("insufficient sale does not create invoice or deduct any roll", async () => {
  await assert.rejects(service().postSale({
    saleId: "sale-insufficient-001",
    lines: [{ materialId: "mat-1", rollId: "roll-2", quantity: 99 }]
  }), error => error.code === "insufficient_roll_stock");
  const [balance, sale] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", "sale-insufficient-001"))
  ]);
  assert.equal(balance.data().available, 5);
  assert.equal(balance.data().revision, 8);
  assert.equal(sale.exists(), false);
});

test("duplicate sale id cannot deduct stock twice", async () => {
  const svc = service();
  const args = {
    saleId: "sale-idempotency-001",
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 2 }]
  };
  await svc.postSale(args);
  await assert.rejects(svc.postSale(args), error => error.code === "stock_sale_already_exists");
  const balance = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1")));
  assert.equal(balance.data().available, 18);
});

test("transfer changes both roll balances and writes both movement records atomically", async () => {
  const result = await service().transfer({
    operationId: "transfer-001", materialId: "mat-1",
    fromRollId: "roll-1", toRollId: "roll-2", quantity: 6
  });
  assert.equal(result.movements.length, 2);
  const [source, target] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2")))
  ]);
  assert.equal(source.data().available, 14);
  assert.equal(target.data().available, 11);
  assert.equal(source.data().revision, 4);
  assert.equal(target.data().revision, 9);
  const [out, incoming] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "transfer-001_out")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "transfer-001_in"))
  ]);
  assert.equal(out.data().type, "out");
  assert.equal(incoming.data().type, "in");
});

test("insufficient transfer leaves both balances and movement collection unchanged", async () => {
  await assert.rejects(service().transfer({
    operationId: "transfer-too-large", materialId: "mat-1",
    fromRollId: "roll-2", toRollId: "roll-1", quantity: 99
  }), error => error.code === "insufficient_roll_stock");
  const [source, target, out, incoming] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "transfer-too-large_out")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "transfer-too-large_in"))
  ]);
  assert.equal(source.data().available, 20);
  assert.equal(target.data().available, 5);
  assert.equal(out.exists(), false);
  assert.equal(incoming.exists(), false);
});

test("duplicate movement identifier is rejected without a second balance change", async () => {
  const svc = service();
  await svc.postMovement({ movementId: "movement-idempotency", materialId: "mat-1", rollId: "roll-1", type: "out", quantity: 2 });
  await assert.rejects(
    svc.postMovement({ movementId: "movement-idempotency", materialId: "mat-1", rollId: "roll-1", type: "out", quantity: 2 }),
    error => error.code === "stock_movement_already_exists"
  );
  const balance = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1")));
  assert.equal(balance.data().available, 18);
});

test("rules reject a balance-only write or a movement-only write", async () => {
  const balanceRef = doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"));
  const movementRef = doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "unpaired-movement");
  await assertFails(updateDoc(balanceRef, {
    available: 19, revision: 4, updatedAt: new Date(), updatedBy: WORKSPACE,
    lastMovementId: "missing-event"
  }));
  await assertFails(setDoc(movementRef, {
    movementId: "unpaired-movement", operationId: "unpaired-movement",
    balanceDocumentId: rollBalanceDocumentId("mat-1", "roll-1"),
    materialId: "mat-1", rollId: "roll-1", type: "out", quantity: 1,
    previousAvailable: 20, nextAvailable: 19, revision: 4, reason: "",
    actorUid: WORKSPACE, createdAt: new Date()
  }));
});

test("purchase invoice creates new roll balances, inbound movements and header atomically", async () => {
  const result = await service().postPurchase({
    purchaseId: "purchase-atomic-001",
    lines: [
      { materialId: "mat-new", rollId: "roll-new-1", quantity: 12.5, unitCost: 3.25, warehouse: "2" },
      { materialId: "mat-new", rollId: "roll-new-2", quantity: 8, unitCost: 3.5, warehouse: "1" }
    ]
  });
  assert.equal(result.rollCount, 2);
  assert.equal(result.movementIds.length, 2);
  const [firstBalance, secondBalance, purchase] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-new", "roll-new-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-new", "roll-new-2"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockPurchases", "purchase-atomic-001"))
  ]);
  assert.equal(firstBalance.data().available, 12.5);
  assert.equal(firstBalance.data().revision, 1);
  assert.equal(firstBalance.data().lastMovementId, result.movementIds[0]);
  assert.equal(secondBalance.data().available, 8);
  assert.equal(Object.keys(purchase.data().linesByMovementId).length, 2);
  assert.equal(purchase.data().linesByMovementId[result.movementIds[0]].unitCost, 3.25);
  for (const movementId of result.movementIds) {
    const movement = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", movementId));
    assert.equal(movement.data().type, "in");
    assert.equal(movement.data().previousAvailable, 0);
    assert.equal(movement.data().revision, 1);
    assert.equal(movement.data().operationId, "purchase-atomic-001");
  }
});

test("legacy purchase invoice bridge validates the current UI shape before atomic ledger posting", async () => {
  const svc = service();
  const result = await svc.postLegacyPurchaseInvoice({
    id: "legacy-purchase-bridge-001",
    no: "PUR-2026-01",
    supplier: "مورد الأقمشة",
    no: "PUR-2026-01",
    d: "2026-12-27",
    notes: "فاتورة تجريبية",
    lines: [
      { mid: "mat-bridge", rid: "roll-bridge-1", q: "15.5", buy: "2.25", warehouse: "2", name: "بالمن 1" },
      { mid: "mat-bridge", rid: "roll-bridge-2", q: "8", buy: "0", warehouse: "3", name: "بالمن 1" }
    ]
  });
  assert.equal(result.purchaseId, "legacy-purchase-bridge-001");
  assert.equal(result.rollCount, 2);
  const [first, second, header] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-bridge", "roll-bridge-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-bridge", "roll-bridge-2"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockPurchases", "legacy-purchase-bridge-001"))
  ]);
  assert.equal(first.data().available, 15.5);
  assert.equal(second.data().available, 8);
  assert.equal(header.data().linesByMovementId[result.movementIds[0]].unitCost, 2.25);
  assert.equal(header.data().linesByMovementId[result.movementIds[1]].unitCost, 0);
  assert.deepEqual(header.data().invoiceMetadata, {
    invoiceNumber: "PUR-2026-01",
    supplier: "مورد الأقمشة",
    invoiceDate: "2026-12-27",
    notes: "فاتورة تجريبية",
    totalCost: 34.88
  });
});

test("legacy purchase invoice commits canonical ledger and legacy sync records in one transaction", async () => {
  const invoiceId = "legacy-purchase-dual-write-001";
  const material = { id: "mat-dual", gid: "group-1", name: "بالمن 1", buy: "2.25", rolls: [
    { id: "roll-dual", name: "رول 1", open: "0", warehouse: "2", buy: "2.25" }
  ] };
  const movement = { id: "movement-dual", mid: "mat-dual", rid: "roll-dual", t: "in", q: "15.5", ts: 1, d: "2026-12-27", note: "فاتورة شراء #PUR-DUAL" };
  const purchase = { id: invoiceId, no: "PUR-DUAL", supplier: "مورد", d: "2026-12-27", notes: "اختبار ذري", ts: 1,
    lines: [{ mid: "mat-dual", rid: "roll-dual", gid: "group-1", groupName: "بالمن", name: "بالمن 1", q: "15.5", buy: "2.25", warehouse: "2" }] };
  const result = await service().postLegacyPurchaseInvoice({
    ...purchase,
    lines: [{ mid: "mat-dual", rid: "roll-dual", q: "15.5", buy: "2.25", warehouse: "2" }],
    legacyWrites: [
      { collection: "stk", id: material.id, record: material },
      { collection: "mov", id: movement.id, record: movement },
      { collection: "pur", id: purchase.id, record: purchase }
    ]
  });
  assert.equal(result.legacyWriteCount, 3);
  const [balance, ledgerPurchase, legacyMaterial, legacyMovement, legacyPurchase] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-dual", "roll-dual"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockPurchases", invoiceId)),
    getDoc(doc(ownerDb, "users", WORKSPACE, "stk", "mat-dual")),
    getDoc(doc(ownerDb, "users", WORKSPACE, "mov", "movement-dual")),
    getDoc(doc(ownerDb, "users", WORKSPACE, "pur", invoiceId))
  ]);
  assert.equal(balance.data().available, 15.5);
  assert.equal(ledgerPurchase.exists(), true);
  assert.deepEqual(JSON.parse(legacyMaterial.data().d), material);
  assert.deepEqual(JSON.parse(legacyMovement.data().d), movement);
  assert.deepEqual(JSON.parse(legacyPurchase.data().d), purchase);
  assert.equal(legacyPurchase.data().del, false);
});

test("legacy sync version conflict blocks all purchase and stock writes", async () => {
  await setDoc(doc(ownerDb, "users", WORKSPACE, "stk", "mat-conflict"), {
    u: 20, del: false, d: JSON.stringify({ id: "mat-conflict", name: "نسخة سحابية" })
  });
  await assert.rejects(service().postLegacyPurchaseInvoice({
    id: "legacy-purchase-conflict-001",
    lines: [{ mid: "mat-conflict", rid: "roll-conflict", q: 5, buy: 1, warehouse: "1" }],
    legacyWrites: [{
      collection: "stk", id: "mat-conflict", expectedU: 10,
      record: { id: "mat-conflict", name: "نسخة محلية" }
    }]
  }), error => error.code === "legacy_purchase_sync_conflict");
  const [balance, purchase, movement] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-conflict", "roll-conflict"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockPurchases", "legacy-purchase-conflict-001")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "purchase_legacy-purchase-conflict-001_mat-conflict_roll-conflict"))
  ]);
  assert.equal(balance.exists(), false);
  assert.equal(purchase.exists(), false);
  assert.equal(movement.exists(), false);
});

test("invalid legacy purchase invoice is rejected before any ledger document is written", async () => {
  await assert.rejects(service().postLegacyPurchaseInvoice({
    id: "legacy-purchase-invalid-001",
    lines: [{ mid: "mat-invalid", rid: "roll-invalid", q: "not-a-number", buy: "1", warehouse: "1" }]
  }), error => error.code === "invalid_legacy_purchase_quantity");
  const [balance, header] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-invalid", "roll-invalid"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockPurchases", "legacy-purchase-invalid-001"))
  ]);
  assert.equal(balance.exists(), false);
  assert.equal(header.exists(), false);
});

test("duplicate purchase id or existing roll identity cannot create a second receipt", async () => {
  const svc = service();
  const args = {
    purchaseId: "purchase-idempotency-001",
    lines: [{ materialId: "mat-new", rollId: "roll-new", quantity: 6, unitCost: 2, warehouse: "3" }]
  };
  await svc.postPurchase(args);
  await assert.rejects(svc.postPurchase(args), error => error.code === "stock_purchase_already_exists");
  await assert.rejects(svc.postPurchase({
    purchaseId: "purchase-different-id",
    lines: args.lines
  }), error => error.code === "purchase_roll_already_exists");
  const balance = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-new", "roll-new")));
  assert.equal(balance.data().available, 6);
  assert.equal(balance.data().revision, 1);
});

test("purchase collision on a later line leaves earlier new rolls uncreated", async () => {
  await assert.rejects(service().postPurchase({
    purchaseId: "purchase-no-partial-001",
    lines: [
      { materialId: "mat-new", rollId: "would-be-created", quantity: 7, unitCost: 1, warehouse: "1" },
      { materialId: "mat-1", rollId: "roll-1", quantity: 2, unitCost: 1, warehouse: "1" }
    ]
  }), error => error.code === "purchase_roll_already_exists");
  const [first, purchase] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-new", "would-be-created"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockPurchases", "purchase-no-partial-001"))
  ]);
  assert.equal(first.exists(), false);
  assert.equal(purchase.exists(), false);
});

test("purchase rules reject a movement linked to a mismatched purchase line", async () => {
  const movementId = "purchase-forged-line-movement";
  const purchaseId = "purchase-forged-line";
  const balanceId = rollBalanceDocumentId("mat-new", "roll-new");
  const batch = writeBatch(ownerDb);
  batch.set(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", balanceId), {
    materialId: "mat-new", rollId: "roll-new", available: 5, revision: 1,
    updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: movementId
  });
  batch.set(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", movementId), {
    movementId, operationId: purchaseId, balanceDocumentId: balanceId,
    materialId: "mat-new", rollId: "roll-new", type: "in", quantity: 5,
    previousAvailable: 0, nextAvailable: 5, revision: 1,
    reason: "purchase-invoice", actorUid: WORKSPACE, createdAt: new Date()
  });
  batch.set(doc(ownerDb, "workspaces", WORKSPACE, "stockPurchases", purchaseId), {
    purchaseId, movementIds: [movementId],
    linesByMovementId: {
      [movementId]: {
        materialId: "different-material", rollId: "different-roll",
        quantity: 5, unitCost: 2, warehouse: "1"
      }
    },
    actorUid: WORKSPACE, createdAt: new Date()
  });
  await assertFails(batch.commit());
});

test("purchase rules validate every movement line, not only the first", async () => {
  const purchaseId = "purchase-forged-second-line";
  const firstMovementId = "purchase-second-line-first";
  const secondMovementId = "purchase-second-line-second";
  const firstBalanceId = rollBalanceDocumentId("mat-first", "roll-first");
  const secondBalanceId = rollBalanceDocumentId("mat-second", "roll-second");
  const batch = writeBatch(ownerDb);
  for (const [materialId, rollId, balanceId, movementId] of [
    ["mat-first", "roll-first", firstBalanceId, firstMovementId],
    ["mat-second", "roll-second", secondBalanceId, secondMovementId]
  ]) {
    batch.set(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", balanceId), {
      materialId, rollId, available: 4, revision: 1,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: movementId
    });
    batch.set(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", movementId), {
      movementId, operationId: purchaseId, balanceDocumentId: balanceId,
      materialId, rollId, type: "in", quantity: 4,
      previousAvailable: 0, nextAvailable: 4, revision: 1,
      reason: "purchase-invoice", actorUid: WORKSPACE, createdAt: new Date()
    });
  }
  batch.set(doc(ownerDb, "workspaces", WORKSPACE, "stockPurchases", purchaseId), {
    purchaseId,
    movementIds: [firstMovementId, secondMovementId],
    linesByMovementId: {
      [firstMovementId]: {
        materialId: "mat-first", rollId: "roll-first",
        quantity: 4, unitCost: 2, warehouse: "1"
      },
      [secondMovementId]: {
        materialId: "forged-material", rollId: "forged-roll",
        quantity: 4, unitCost: 2, warehouse: "1"
      }
    },
    actorUid: WORKSPACE, createdAt: new Date()
  });
  await assertFails(batch.commit());
});

test("employee cannot read or mutate canonical roll ledger", async () => {
  const balanceRef = doc(employeeDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"));
  const movementRef = doc(employeeDb, "workspaces", WORKSPACE, "stockMovements", "employee-forged");
  const purchaseRef = doc(employeeDb, "workspaces", WORKSPACE, "stockPurchases", "employee-purchase");
  await assertFails(getDoc(balanceRef));
  await assertFails(getDoc(purchaseRef));
  await assertFails(setDoc(movementRef, { movementId: "employee-forged" }));
  await assertFails(setDoc(purchaseRef, { purchaseId: "employee-purchase" }));
});

test("adapter rejects employee and cross-workspace sessions before Firestore access", async () => {
  assert.throws(() => createRollStockFirestore(ownerApi, ownerDb, {
    uid: "employee-1", workspaceId: WORKSPACE, role: "employee"
  }), error => error.code === "active_owner_session_required");
  assert.throws(() => createRollStockFirestore(ownerApi, ownerDb, {
    uid: "owner-other", workspaceId: WORKSPACE, role: "owner"
  }), error => error.code === "active_owner_session_required");
});


test("manual movement and legacy movement mirror commit atomically", async () => {
  const svc = service();
  const record = { id: "manual-legacy-out", mid: "mat-1", rid: "roll-1", t: "out", q: "2", note: "damaged" };
  const result = await svc.postMovement({
    movementId: record.id, materialId: record.mid, rollId: record.rid,
    type: "out", quantity: 2, reason: record.note,
    legacyWrite: { collection: "mov", id: record.id, expectedU: null, record }
  });
  assert.equal(result.available, 18);
  const [balance, movement, legacy] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", record.id)),
    getDoc(doc(ownerDb, "users", WORKSPACE, "mov", record.id))
  ]);
  assert.equal(balance.data().available, 18);
  assert.equal(movement.exists(), true);
  assert.deepEqual(JSON.parse(legacy.data().d), record);
  assert.equal(legacy.data().del, false);
});

test("legacy movement mirror rejects a record that differs from the canonical stock operation", async () => {
  const mismatches = [
    { mid: "mat-other", rid: "roll-1", t: "out", q: "2" },
    { mid: "mat-1", rid: "roll-other", t: "out", q: "2" },
    { mid: "mat-1", rid: "roll-1", t: "adj", q: "2" },
    { mid: "mat-1", rid: "roll-1", t: "out", q: "3" }
  ];
  for (let index = 0; index < mismatches.length; index++) {
    const id = "legacy-movement-mismatch-" + index;
    await assert.rejects(service().postMovement({
      movementId: id, materialId: "mat-1", rollId: "roll-1",
      type: "out", quantity: 2,
      legacyWrite: { collection: "mov", id, expectedU: null, record: { id, ...mismatches[index] } }
    }), error => error.code === "legacy_movement_payload_mismatch");
    const [balance, movement, legacy] = await Promise.all([
      getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
      getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", id)),
      getDoc(doc(ownerDb, "users", WORKSPACE, "mov", id))
    ]);
    assert.equal(balance.data().available, 20);
    assert.equal(movement.exists(), false);
    assert.equal(legacy.exists(), false);
  }
});

test("legacy movement mirror conflict blocks canonical balance and movement writes", async () => {
  await setDoc(doc(ownerDb, "users", WORKSPACE, "mov", "manual-legacy-conflict"), {
    u: 50, del: false, d: JSON.stringify({ id: "manual-legacy-conflict", note: "remote newer" })
  });
  await assert.rejects(service().postMovement({
    movementId: "manual-legacy-conflict", materialId: "mat-1", rollId: "roll-1",
    type: "out", quantity: 2,
    legacyWrite: {
      collection: "mov", id: "manual-legacy-conflict", expectedU: 10,
      record: { id: "manual-legacy-conflict", mid: "mat-1", rid: "roll-1", t: "out", q: "2" }
    }
  }), error => error.code === "legacy_movement_sync_conflict");
  const [balance, movement] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "manual-legacy-conflict"))
  ]);
  assert.equal(balance.data().available, 20);
  assert.equal(movement.exists(), false);
});

test("manual stock out and adjustment update balance exactly once with audit movements", async () => {
  const svc = service();
  const out = await svc.postMovement({
    movementId: "manual-out-001", materialId: "mat-1", rollId: "roll-1",
    type: "out", quantity: 3, reason: "manual issue"
  });
  assert.equal(out.available, 17);
  const adjustment = await svc.postMovement({
    movementId: "manual-adjust-001", materialId: "mat-1", rollId: "roll-1",
    type: "adj", quantity: -2, reason: "stock count correction"
  });
  assert.equal(adjustment.available, 15);
  assert.equal(adjustment.revision, 5);
  const [balance, outMovement, adjustmentMovement] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "manual-out-001")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "manual-adjust-001"))
  ]);
  assert.equal(balance.data().available, 15);
  assert.equal(balance.data().revision, 5);
  assert.equal(outMovement.data().type, "out");
  assert.equal(adjustmentMovement.data().type, "adj");
  assert.equal(adjustmentMovement.data().quantity, -2);
});

test("manual stock out cannot make a roll negative or leave a movement behind", async () => {
  await assert.rejects(service().postMovement({
    movementId: "manual-out-too-large", materialId: "mat-1", rollId: "roll-2",
    type: "out", quantity: 6, reason: "over issue"
  }), error => error.code === "insufficient_roll_stock");
  const [balance, movement] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "manual-out-too-large"))
  ]);
  assert.equal(balance.data().available, 5);
  assert.equal(balance.data().revision, 8);
  assert.equal(movement.exists(), false);
});

test("duplicate transfer operation cannot move the same quantity twice", async () => {
  const svc = service();
  const args = {
    operationId: "transfer-idempotency", materialId: "mat-1",
    fromRollId: "roll-1", toRollId: "roll-2", quantity: 2
  };
  await svc.transfer(args);
  await assert.rejects(svc.transfer(args), error => error.code === "stock_transfer_already_exists");
  const [source, target] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-2")))
  ]);
  assert.equal(source.data().available, 18);
  assert.equal(target.data().available, 7);
});

test("concurrent duplicate sale submissions deduct a roll only once", async () => {
  const svc = service();
  const args = {
    saleId: "sale-concurrent-post",
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 7 }]
  };
  const results = await Promise.allSettled([
    svc.postSale(args),
    svc.postSale(args)
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);
  const [balance, sale, movement] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", "sale-concurrent-post")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "sale_sale-concurrent-post_mat-1_roll-1"))
  ]);
  assert.equal(balance.data().available, 13);
  assert.equal(balance.data().revision, 4);
  assert.equal(sale.exists(), true);
  assert.equal(sale.data().movementIds.length, 1);
  assert.equal(movement.exists(), true);
  assert.equal(movement.data().quantity, 7);
});


test("roll archive is atomic, requires a migrated zero balance, and preserves movement history", async () => {
  const material = {
    id: "mat-archive-roll", name: "بالمن",
    rolls: [{ id: "roll-archive", name: "رول 2", open: "0", warehouse: "2" }]
  };
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "users", WORKSPACE, "stk", material.id), {
      u: 10, del: false, d: JSON.stringify(material)
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(material.id, "roll-archive")), {
      materialId: material.id, rollId: "roll-archive", available: 0, revision: 2,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "archive-history"
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "stockMovements", "archive-history"), {
      movementId: "archive-history", materialId: material.id, rollId: "roll-archive",
      type: "out", quantity: 3, previousAvailable: 3, nextAvailable: 0
    });
  });
  const result = await service().archiveLegacyRoll({
    materialId: material.id, rollId: "roll-archive", record: material, expectedU: 10
  });
  assert.equal(result.archived, true);
  const [stock, balance, history] = await Promise.all([
    getDoc(doc(ownerDb, "users", WORKSPACE, "stk", material.id)),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(material.id, "roll-archive"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "archive-history"))
  ]);
  const saved = JSON.parse(stock.data().d);
  assert.equal(saved.rolls[0].archived, true);
  assert.equal(saved.rolls[0].id, "roll-archive");
  assert.equal(balance.data().available, 0);
  assert.equal(history.exists(), true);
  const tombstone = await getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockRollArchives", rollBalanceDocumentId(material.id, "roll-archive")));
  assert.equal(tombstone.exists(), true);
  assert.equal(tombstone.data().materialId, material.id);
  assert.equal(tombstone.data().rollId, "roll-archive");
});

test("a zero-balance roll with an active linked invoice can be archived, but that invoice cannot be voided afterwards", async () => {
  const materialId = "mat-archive-linked-sale";
  const rollId = "roll-archive-linked-sale";
  const saleId = "sale-archive-linked-sale";
  const material = {
    id: materialId, name: "بالمن",
    rolls: [{ id: rollId, name: "رول مرتبط بفاتورة", open: "4", warehouse: "1" }]
  };
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "users", WORKSPACE, "stk", materialId), {
      u: 10, del: false, d: JSON.stringify(material)
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(materialId, rollId)), {
      materialId, rollId, available: 4, revision: 1,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "seed-linked-sale"
    });
  });
  const svc = service();
  await svc.postSale({ saleId, lines: [{ materialId, rollId, quantity: 4 }] });
  const archived = await svc.archiveLegacyRoll({
    materialId, rollId, record: material, expectedU: 10
  });
  assert.equal(archived.archived, true);
  assert.equal(archived.available, 0);
  await assert.rejects(svc.changeSaleState({
    saleId, changeId: "void-after-roll-archive", action: "void"
  }), error => error.code === "roll_archived");
  const [balance, sale, tombstone, voidMovement] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(materialId, rollId))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", saleId)),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockRollArchives", rollBalanceDocumentId(materialId, rollId))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "void-after-roll-archive_" + encodeURIComponent(materialId) + "_" + encodeURIComponent(rollId)))
  ]);
  assert.equal(balance.data().available, 0);
  assert.equal(sale.exists(), true);
  assert.equal(tombstone.exists(), true);
  assert.equal(voidMovement.exists(), false);
});

test("an archived roll cannot be restored by voiding a historical sale", async () => {
  const materialId = "mat-archive-sale-restore";
  const rollId = "roll-archive-sale-restore";
  const saleId = "sale-archive-sale-restore";
  const svc = service();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(materialId, rollId)), {
      materialId, rollId, available: 10, revision: 1,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "seed-archive-sale-restore"
    });
  });
  await svc.postSale({ saleId, lines: [{ materialId, rollId, quantity: 4 }] });
  await svc.changeSaleState({ saleId, changeId: "void-archive-sale-restore", action: "void" });
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "workspaces", WORKSPACE, "stockRollArchives", rollBalanceDocumentId(materialId, rollId)), {
      materialId, rollId, archivedAt: new Date(), archivedBy: WORKSPACE
    });
  });
  await assert.rejects(svc.changeSaleState({
    saleId, changeId: "restore-archived-sale-restore", action: "restore"
  }), error => error.code === "roll_archived");
  const [balance, state, movement] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(materialId, rollId))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSaleStates", saleId)),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "restore-archived-sale-restore_" + encodeURIComponent(materialId) + "_" + encodeURIComponent(rollId)))
  ]);
  assert.equal(balance.data().available, 10);
  assert.equal(state.data().state, "void");
  assert.equal(movement.exists(), false);
});

test("archived roll tombstones block later inbound, sale, and warehouse transfer operations", async () => {
  const materialId = "mat-archived-guard";
  const rollId = "roll-archived-guard";
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "workspaces", WORKSPACE, "stockRollArchives", rollBalanceDocumentId(materialId, rollId)), {
      materialId, rollId, archivedAt: new Date(), archivedBy: WORKSPACE
    });
  });
  const svc = service();
  await assert.rejects(svc.postMovement({
    movementId: "archived-in-attempt", materialId, rollId, type: "in", quantity: 3
  }), error => error.code === "roll_archived");
  await assert.rejects(svc.postSale({
    saleId: "archived-sale-attempt",
    lines: [{ materialId, rollId, quantity: 1 }]
  }), error => error.code === "roll_archived");
  await assert.rejects(svc.transfer({
    operationId: "archived-transfer-attempt", materialId, fromRollId: rollId,
    toRollId: "roll-2", quantity: 1
  }), error => error.code === "roll_archived");
  const [balance, movement, sale] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(materialId, rollId))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "archived-in-attempt")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", "archived-sale-attempt"))
  ]);
  assert.equal(balance.exists(), false);
  assert.equal(movement.exists(), false);
  assert.equal(sale.exists(), false);
});

test("roll archive rejects nonzero or unmigrated balance without changing stock metadata", async () => {
  const material = {
    id: "mat-archive-guard", name: "بالمن",
    rolls: [{ id: "roll-archive-guard", name: "رول 1", open: "0", warehouse: "1" }]
  };
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "users", WORKSPACE, "stk", material.id), {
      u: 10, del: false, d: JSON.stringify(material)
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(material.id, "roll-archive-guard")), {
      materialId: material.id, rollId: "roll-archive-guard", available: 2, revision: 1,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "seed"
    });
  });
  const missing = {
    id: "mat-archive-missing", name: "بالمن",
    rolls: [{ id: "roll-archive-missing", name: "رول 1", open: "0", warehouse: "1" }]
  };
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "users", WORKSPACE, "stk", missing.id), {
      u: 10, del: false, d: JSON.stringify(missing)
    });
  });
  await assert.rejects(service().archiveLegacyRoll({
    materialId: missing.id, rollId: "roll-archive-missing", record: missing, expectedU: 10
  }), error => error.code === "roll_balance_not_migrated");
  await assert.rejects(service().archiveLegacyRoll({
    materialId: material.id, rollId: "roll-archive-guard", record: material, expectedU: 10
  }), error => error.code === "roll_stock_not_zero");
  const stock = await getDoc(doc(ownerDb, "users", WORKSPACE, "stk", material.id));
  assert.equal(JSON.parse(stock.data().d).rolls[0].archived, undefined);
});

test("roll archive rejects stale metadata and does not archive a newer stock record", async () => {
  const material = {
    id: "mat-archive-conflict", name: "بالمن",
    rolls: [{ id: "roll-archive-conflict", name: "رول 1", open: "0", warehouse: "1" }]
  };
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "users", WORKSPACE, "stk", material.id), {
      u: 25, del: false, d: JSON.stringify(material)
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(material.id, "roll-archive-conflict")), {
      materialId: material.id, rollId: "roll-archive-conflict", available: 0, revision: 1,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "seed"
    });
  });
  await assert.rejects(service().archiveLegacyRoll({
    materialId: material.id, rollId: "roll-archive-conflict", record: material, expectedU: 20
  }), error => error.code === "legacy_stock_sync_conflict");
  const stock = await getDoc(doc(ownerDb, "users", WORKSPACE, "stk", material.id));
  assert.equal(JSON.parse(stock.data().d).rolls[0].archived, undefined);
});

test("concurrent different sales cannot oversell the same roll", async () => {
  const svc = service();
  const submit = saleId => svc.postSale({
    saleId,
    lines: [{ materialId: "mat-1", rollId: "roll-1", quantity: 12 }]
  });
  const results = await Promise.allSettled([
    submit("sale-competing-a"),
    submit("sale-competing-b")
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);
  const [balance, saleA, saleB, movementA, movementB] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId("mat-1", "roll-1"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", "sale-competing-a")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockSales", "sale-competing-b")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "sale_sale-competing-a_mat-1_roll-1")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "sale_sale-competing-b_mat-1_roll-1"))
  ]);
  assert.equal(balance.data().available, 8);
  assert.equal(balance.data().revision, 4);
  assert.equal(Number(saleA.exists()) + Number(saleB.exists()), 1);
  assert.equal(Number(movementA.exists()) + Number(movementB.exists()), 1);
});


test("material archive requires every active roll at zero and preserves all roll history under one material tombstone", async () => {
  const materialId = "mat-archive-atomic";
  const record = {
    id: materialId, name: "Archive test material",
    rolls: [
      { id: "archive-roll-a", name: "Roll A", warehouse: "1" },
      { id: "archive-roll-b", name: "Roll B", warehouse: "2" }
    ]
  };
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(materialId, "archive-roll-a")), {
      materialId, rollId: "archive-roll-a", available: 0, revision: 2,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "archive-seed-a"
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(materialId, "archive-roll-b")), {
      materialId, rollId: "archive-roll-b", available: 0, revision: 5,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "archive-seed-b"
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "stockMovements", "archive-historical-movement"), {
      movementId: "archive-historical-movement", materialId, rollId: "archive-roll-a",
      type: "out", quantity: 3, previousAvailable: 3, nextAvailable: 0,
      revision: 2, operationId: "old-sale", reason: "sale-invoice",
      actorUid: WORKSPACE, createdAt: new Date()
    });
    await setDoc(doc(db, "users", WORKSPACE, "stk", materialId), {
      u: 10, del: false, d: JSON.stringify(record)
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "stockSales", "archive-historical-sale"), {
      saleId: "archive-historical-sale",
      lines: [{ materialId, rollId: "archive-roll-a", quantity: 1 }],
      movementIds: ["archive-historical-sale-movement"], actorUid: WORKSPACE, createdAt: new Date()
    });
    await setDoc(doc(db, "workspaces", WORKSPACE, "stockSaleStates", "archive-historical-sale"), {
      saleId: "archive-historical-sale", state: "active", revision: 1,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastChangeId: ""
    });
  });
  const result = await service().archiveLegacyMaterial({ materialId, record, expectedU: 10 });
  assert.equal(result.archived, true);
  assert.deepEqual(result.rollIds.sort(), ["archive-roll-a", "archive-roll-b"]);
  const [materialArchive, rollA, rollB, stock, history, balanceA] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMaterialArchives", materialId)),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockRollArchives", rollBalanceDocumentId(materialId, "archive-roll-a"))),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockRollArchives", rollBalanceDocumentId(materialId, "archive-roll-b"))),
    getDoc(doc(ownerDb, "users", WORKSPACE, "stk", materialId)),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMovements", "archive-historical-movement")),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(materialId, "archive-roll-a")))
  ]);
  assert.equal(materialArchive.exists(), true);
  assert.equal(materialArchive.data().rollIds.length, 2);
  assert.equal(rollA.exists(), false);
  assert.equal(rollB.exists(), false);
  assert.equal(JSON.parse(stock.data().d).archived, true);
  assert.equal(JSON.parse(stock.data().d).rolls.every(roll => roll.archived === true), true);
  assert.equal(history.exists(), true);
  assert.equal(balanceA.data().available, 0);
  assert.equal(balanceA.data().revision, 2);
  await assert.rejects(service().postMovement({
    materialId, rollId: "archive-new-roll", movementId: "archive-blocked-in",
    type: "in", quantity: 4
  }), error => error.code === "material_archived");
  await assert.rejects(service().postPurchase({
    purchaseId: "archive-blocked-purchase",
    lines: [{ materialId, rollId: "archive-new-purchase-roll", quantity: 4, unitCost: 1, warehouse: "1" }]
  }), error => error.code === "material_archived");
  await assert.rejects(service().postSale({
    saleId: "archive-blocked-sale",
    lines: [{ materialId, rollId: "archive-roll-a", quantity: 1 }]
  }), error => error.code === "material_archived");
  await assert.rejects(service().transfer({
    materialId, fromRollId: "archive-roll-a", toRollId: "archive-roll-b",
    operationId: "archive-blocked-transfer", quantity: 1
  }), error => error.code === "material_archived");
  const staged = { ...record, rolls: record.rolls.map(roll => ({ ...roll, warehouse: "3" })) };
  await assert.rejects(service().moveRollWarehouse({
    materialId, rollId: "archive-roll-a", operationId: "archive-blocked-warehouse",
    fromWarehouse: "1", toWarehouse: "3", record: staged, expectedU: result.legacyStamp
  }), error => error.code === "material_archived");
  await assert.rejects(service().archiveLegacyRoll({
    materialId, rollId: "archive-roll-a", record, expectedU: result.legacyStamp
  }), error => error.code === "material_archived");
  await assert.rejects(service().syncLegacyStock({
    id: materialId, record: result.record, expectedU: result.legacyStamp
  }), error => error.code === "material_archived");
  await assert.rejects(service().changeSaleState({
    saleId: "archive-historical-sale", changeId: "archive-blocked-void", action: "void"
  }), error => error.code === "material_archived");
  await assert.rejects(service().archiveLegacyMaterial({
    materialId, record: result.record, expectedU: result.legacyStamp
  }), error => error.code === "material_already_archived");
});

test("material archive rejects nonzero stock without creating tombstones or changing legacy metadata", async () => {
  const materialId = "mat-archive-nonzero";
  const record = { id: materialId, rolls: [{ id: "archive-nonzero-roll", warehouse: "1" }] };
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "workspaces", WORKSPACE, "rollBalances", rollBalanceDocumentId(materialId, "archive-nonzero-roll")), {
      materialId, rollId: "archive-nonzero-roll", available: 2.5, revision: 1,
      updatedAt: new Date(), updatedBy: WORKSPACE, lastMovementId: "nonzero-seed"
    });
    await setDoc(doc(db, "users", WORKSPACE, "stk", materialId), {
      u: 4, del: false, d: JSON.stringify(record)
    });
  });
  await assert.rejects(service().archiveLegacyMaterial({
    materialId, record, expectedU: 4
  }), error => error.code === "material_archive_stock_not_zero");
  const [materialArchive, rollArchive, stock] = await Promise.all([
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockMaterialArchives", materialId)),
    getDoc(doc(ownerDb, "workspaces", WORKSPACE, "stockRollArchives", rollBalanceDocumentId(materialId, "archive-nonzero-roll"))),
    getDoc(doc(ownerDb, "users", WORKSPACE, "stk", materialId))
  ]);
  assert.equal(materialArchive.exists(), false);
  assert.equal(rollArchive.exists(), false);
  assert.equal(JSON.parse(stock.data().d).archived, undefined);
});
