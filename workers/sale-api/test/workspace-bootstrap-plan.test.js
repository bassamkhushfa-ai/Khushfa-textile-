import test from "node:test";
import assert from "node:assert/strict";
import { buildWorkspaceBootstrapPlan } from "../src/workspace-bootstrap-plan.js";
import { buildLegacyInventoryPreview } from "../src/legacy-migration-preview.js";

function makePreview() {
  return buildLegacyInventoryPreview({
    stkg:[{id:"g1",name:"Group"}],
    stk:[{id:"m1",gid:"g1",name:"Fabric",num:"F1",ws:"10",rt:"12",rolls:[
      {id:"r1",name:"Roll 1",warehouse:"1",open:"20"},
      {id:"r2",name:"Roll 2",warehouse:"2",open:"10"}
    ]}],
    mov:[{mid:"m1",rid:"r1",t:"out",q:"2"}],
    sal:[]
  });
}
const approval = {
  preview: makePreview(),
  workspaceId: "staging-khushfa",
  workspaceExchangeRate: 150,
  backupReference: "owner-export-2026-12-23",
  backupVerified: true,
  ownerApproved: true
};

test("creates a read-only staging manifest preserving legacy IDs and current balances", () => {
  const plan = buildWorkspaceBootstrapPlan(approval);
  assert.equal(plan.readOnly, true);
  assert.equal(plan.stagingOnly, true);
  assert.equal(plan.writesPerformed, 0);
  assert.equal(plan.itemCount, 1);
  assert.equal(plan.rollCount, 2);
  assert.equal(plan.partitionCount, 2);
  assert.equal(plan.documents.find(x => x.path.endsWith("/inventory/m1")).data.legacyItemId, "m1");
  assert.equal(plan.documents.find(x => x.path.endsWith("/rolls/r1")).data.legacyRollId, "r1");
  assert.equal(plan.documents.find(x => x.path.endsWith("/stockPartitions/warehouse_1")).data.balances.r1, 18);
  assert.equal(plan.documents.find(x => x.path.endsWith("/settings/financial")).data.usdToSypRate, 150);
});

test("refuses bootstrap without a verified backup or explicit owner approval", () => {
  assert.throws(() => buildWorkspaceBootstrapPlan({...approval, backupVerified:false}), {code:"verified_backup_required"});
  assert.throws(() => buildWorkspaceBootstrapPlan({...approval, ownerApproved:false}), {code:"owner_approval_required"});
});

test("refuses integrity issues and historical currency review", () => {
  const bad = {...approval, preview:{...approval.preview, issues:[{code:"negative_roll_balance"}]}};
  assert.throws(() => buildWorkspaceBootstrapPlan(bad), {code:"preview_has_data_integrity_issues"});
  const priceReview = {...approval, preview:{...approval.preview, requiresPriceCurrencyReview:true}};
  assert.throws(() => buildWorkspaceBootstrapPlan(priceReview), {code:"historical_price_review_required"});
});

test("refuses invalid rate and inconsistent roll counts", () => {
  assert.throws(() => buildWorkspaceBootstrapPlan({...approval, workspaceExchangeRate:0}), {code:"valid_workspace_rate_required"});
  const badCount = {...approval, preview:{...approval.preview, counts:{...approval.preview.counts, mappedRolls:99}}};
  assert.throws(() => buildWorkspaceBootstrapPlan(badCount), {code:"roll_count_mismatch"});
});
