import { planLegacyRollBalanceMigration } from "./roll-stock-ledger.mjs";

/**
 * Read-only preflight report for a KHUSHFA legacy stock snapshot.
 * It never writes Firestore or changes the supplied backup.
 */
export function buildLegacyRollMigrationAuditReport(snapshot, existingBalances = {}) {
  if (!snapshot || !Array.isArray(snapshot.materials) ||
      !Array.isArray(snapshot.movements) || !Array.isArray(snapshot.sales)) {
    throw Object.assign(new Error("invalid_legacy_snapshot"), { code: "invalid_legacy_snapshot" });
  }

  // The planner performs strict identity, quantity, reference, and balance checks.
  const plan = planLegacyRollBalanceMigration(snapshot, existingBalances);
  const materials = snapshot.materials.filter(material => material && !material.external);
  const activeSales = snapshot.sales.filter(sale => sale && !sale.void);
  const activeSaleLines = activeSales.reduce((total, sale) =>
    total + (Array.isArray(sale.lines) ? sale.lines.filter(line => line && !line.external).length : 0), 0);
  const totalAvailable = Math.round(
    plan.balances.reduce((total, balance) => total + balance.available, 0) * 100
  ) / 100;

  return Object.freeze({
    readOnly: true,
    readyForReview: true,
    materialCount: materials.length,
    rollCount: plan.rollCount,
    movementCount: snapshot.movements.filter(Boolean).length,
    activeSaleCount: activeSales.length,
    activeSaleLineCount: activeSaleLines,
    matchedExistingBalanceCount: plan.matchedExisting,
    balancesToCreateCount: plan.createCount,
    totalAvailable,
    balances: plan.balances
  });
}
