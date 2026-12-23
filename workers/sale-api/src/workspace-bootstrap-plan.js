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

  for (const item of preview.items) {
    const itemId = cleanId(item.id, "invalid_item_id");
    if (itemIds.has(itemId)) fail("duplicate_item_id");
    itemIds.add(itemId);
    if (!Array.isArray(item.rolls) || !item.rolls.length) fail("item_rolls_required");
    documents.push({
      path: `workspaces/${workspace}/inventory/${itemId}`,
      data: {
        legacyItemId: itemId,
        name: String(item.name || ""),
        groupId: String(item.groupId || ""),
        sku: String(item.sku || ""),
        wholesalePrice: Number(item.wholesalePriceUsd),
        retailPrice: Number(item.retailPriceUsd)
      }
    });
    for (const roll of item.rolls) {
      const rollId = cleanId(roll.id, "invalid_roll_id");
      const key = itemId + "/" + rollId;
      if (rollKeys.has(key)) fail("duplicate_roll_id");
      rollKeys.add(key);
      if (!Number.isFinite(Number(roll.quantity)) || Number(roll.quantity) < 0) fail("invalid_roll_balance");
      documents.push({
        path: `workspaces/${workspace}/inventory/${itemId}/rolls/${rollId}`,
        data: {
          legacyRollId: rollId,
          name: String(roll.name || ""),
          warehouse: String(roll.warehouse || "1")
        }
      });
    }
  }

  const partitionIds = new Set();
  for (const partition of preview.partitions) {
    const partitionId = cleanId(partition.id, "invalid_partition_id");
    if (partitionIds.has(partitionId)) fail("duplicate_partition_id");
    partitionIds.add(partitionId);
    if (!partition.balances || typeof partition.balances !== "object" || Array.isArray(partition.balances)) {
      fail("invalid_partition_balances");
    }
    const balances = {};
    for (const [rollId, balance] of Object.entries(partition.balances)) {
      cleanId(rollId, "invalid_partition_roll_id");
      if (!Number.isFinite(Number(balance)) || Number(balance) < 0) fail("invalid_partition_balance");
      balances[rollId] = Number(balance);
    }
    documents.push({
      path: `workspaces/${workspace}/stockPartitions/${partitionId}`,
      data: { warehouse: String(partition.warehouse || ""), balances }
    });
  }

  const expectedRollCount = preview.counts.mappedRolls;
  if (rollKeys.size !== expectedRollCount) fail("roll_count_mismatch");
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
    approvalRecorded: true,
    documentCount: documents.length,
    itemCount: itemIds.size,
    rollCount: rollKeys.size,
    partitionCount: partitionIds.size,
    documents
  };
}
