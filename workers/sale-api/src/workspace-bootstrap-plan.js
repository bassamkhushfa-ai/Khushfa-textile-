/**
 * Build a deterministic, read-only staging bootstrap manifest.
 * This module never writes to Firestore or touches the live application.
 */
export function buildWorkspaceBootstrapPlan({
  preview,
  workspaceId,
  workspaceExchangeRate,
  backupReference,
  backupVerified,
  ownerApproved
}) {
  const fail = code => { throw Object.assign(new Error(code), { code }); };
  const cleanId = (value, code) => {
    const id = String(value == null ? "" : value);
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) fail(code);
    return id;
  };
  const rate = Number(workspaceExchangeRate);
  if (!preview || preview.readOnly !== true) fail("read_only_preview_required");
  if (backupVerified !== true || !String(backupReference || "").trim()) fail("verified_backup_required");
  if (ownerApproved !== true) fail("owner_approval_required");
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1000000000) fail("valid_workspace_rate_required");
  if (!preview.counts || !Array.isArray(preview.items) || !Array.isArray(preview.partitions) ||
      !Array.isArray(preview.issues) || !Array.isArray(preview.salePriceAudit)) fail("invalid_preview_shape");
  if (preview.issues.length) fail("preview_has_data_integrity_issues");
  if (preview.requiresPriceCurrencyReview || preview.salePriceAudit.some(x => x.status !== "match")) {
    fail("historical_price_review_required");
  }

  const workspace = cleanId(workspaceId, "invalid_workspace");
  const documents = [];
  const itemIds = new Set();
  const rollKeys = new Set();
  const expectedBalances = new Map();

  for (const item of preview.items) {
    const itemId = cleanId(item.id, "invalid_item_id");
    if (itemIds.has(itemId)) fail("duplicate_item_id");
    itemIds.add(itemId);
    if (!Array.isArray(item.rolls) || !item.rolls.length) fail("item_rolls_required");
    const wholesalePrice = Number(item.wholesalePriceUsd);
    const retailPrice = Number(item.retailPriceUsd);
    if (!Number.isFinite(wholesalePrice) || wholesalePrice < 0 ||
        !Number.isFinite(retailPrice) || retailPrice < 0) fail("invalid_catalog_price");

    documents.push({
      path: `workspaces/${workspace}/inventory/${itemId}`,
      data: {
        legacyItemId: itemId,
        name: String(item.name || ""),
        groupId: String(item.groupId || ""),
        sku: String(item.sku || ""),
        wholesalePrice,
        retailPrice
      }
    });
    for (const roll of item.rolls) {
      const rollId = cleanId(roll.id, "invalid_roll_id");
      if (rollKeys.has(rollId)) fail("duplicate_roll_id");
      rollKeys.add(rollId);
      const warehouse = String(roll.warehouse || "");
      if (!["1", "2", "3"].includes(warehouse)) fail("invalid_roll_warehouse");
      const quantity = Number(roll.quantity);
      if (!Number.isFinite(quantity) || quantity < 0) fail("invalid_roll_balance");
      const partitionId = "warehouse_" + warehouse;
      expectedBalances.set(rollId, { partitionId, quantity });
      documents.push({
        path: `workspaces/${workspace}/inventory/${itemId}/rolls/${rollId}`,
        data: {
          legacyRollId: rollId,
          name: String(roll.name || ""),
          warehouse
        }
      });
    }
  }

  if (preview.counts.mappedMaterials !== itemIds.size) fail("material_count_mismatch");
  if (preview.counts.mappedRolls !== rollKeys.size) fail("roll_count_mismatch");

  const partitionIds = new Set();
  const seenPartitionRolls = new Set();
  for (const partition of preview.partitions) {
    const partitionId = cleanId(partition.id, "invalid_partition_id");
    if (partitionIds.has(partitionId)) fail("duplicate_partition_id");
    partitionIds.add(partitionId);
    const warehouse = String(partition.warehouse || "");
    if (!["1", "2", "3"].includes(warehouse) || partitionId !== "warehouse_" + warehouse) {
      fail("partition_warehouse_mismatch");
    }
    if (!partition.balances || typeof partition.balances !== "object" || Array.isArray(partition.balances)) {
      fail("invalid_partition_balances");
    }
    const balances = {};
    for (const [rawRollId, rawBalance] of Object.entries(partition.balances)) {
      const rollId = cleanId(rawRollId, "invalid_partition_roll_id");
      const expected = expectedBalances.get(rollId);
      if (!expected) fail("orphan_partition_roll");
      if (expected.partitionId !== partitionId) fail("roll_partition_mismatch");
      if (seenPartitionRolls.has(rollId)) fail("duplicate_partition_roll");
      const balance = Number(rawBalance);
      if (!Number.isFinite(balance) || balance < 0) fail("invalid_partition_balance");
      if (Math.abs(balance - expected.quantity) > 0.0001) fail("partition_balance_mismatch");
      seenPartitionRolls.add(rollId);
      balances[rollId] = balance;
    }
    documents.push({
      path: `workspaces/${workspace}/stockPartitions/${partitionId}`,
      data: { warehouse, balances }
    });
  }

  if (seenPartitionRolls.size !== rollKeys.size) fail("partition_roll_coverage_mismatch");
  const expectedPartitionCount = new Set([...expectedBalances.values()].map(x => x.partitionId)).size;
  if (partitionIds.size !== expectedPartitionCount || preview.counts.partitions !== partitionIds.size) {
    fail("partition_count_mismatch");
  }

  const settingsPath = `workspaces/${workspace}/settings/financial`;
  documents.push({
    path: settingsPath,
    data: { currency: "USD_SYP", usdToSypRate: rate }
  });

  return {
    readOnly: true,
    stagingOnly: true,
    writesPerformed: 0,
    workspaceId: workspace,
    backupReference: String(backupReference).trim(),
    gates: {
      backupVerificationClaimedByCaller: true,
      ownerApprovalClaimedByCaller: true,
      independentlyVerified: false
    },
    documentCount: documents.length,
    itemCount: itemIds.size,
    rollCount: rollKeys.size,
    partitionCount: partitionIds.size,
    documents
  };
}
