'use strict';

/* Read-only baseline audit for an explicitly supplied legacy snapshot.
   It never reads local storage/Firebase or writes data. A baseline is not a
   target reconciliation and never authorizes cutover. */
const { createHash } = require('node:crypto');
const { adaptLegacySnapshot } = require('./legacy-snapshot-adapter');
const { inventoryTotals, invoiceTotals, customerBalances } = require('./financial-metrics');

function sum(values) {
  return Math.round((values.reduce((total, value) => total + value, 0) + Number.EPSILON) * 100) / 100;
}

function buildLegacyAudit(snapshot) {
  const adapted = adaptLegacySnapshot(snapshot);
  const finance = adapted.managerFinance;
  const invTotals = inventoryTotals(finance.inventory);
  const invoice = invoiceTotals(finance.saleCosts);
  const balances = customerBalances(finance.customerLedger);

  const collections = Object.entries(adapted.sourceManifest).map(([name, value]) => ({
    name,
    count: value.count,
    idDigest: createHash('sha256').update(value.ids.join('\n')).digest('hex')
  }));

  const warehouseMeters = {};
  let rawRemainingMeters = 0;
  for (const roll of finance.inventory) {
    rawRemainingMeters += roll.remainingMeters;
    warehouseMeters[roll.warehouse] = (warehouseMeters[roll.warehouse] || 0) + Math.max(0, roll.remainingMeters);
  }
  for (const key of Object.keys(warehouseMeters)) {
    warehouseMeters[key] = Math.round((warehouseMeters[key] + Number.EPSILON) * 10000) / 10000;
  }

  const incompleteProfitInvoiceIds = [...invoice.profitCompleteness.entries()]
    .filter(([, complete]) => !complete)
    .map(([id]) => id)
    .sort();

  const customerBalancesByCurrency = {};
  for (const [key, amount] of balances.entries()) {
    const separator = key.lastIndexOf('|');
    const currency = key.slice(separator + 1);
    customerBalancesByCurrency[currency] = (customerBalancesByCurrency[currency] || 0) + amount;
  }

  const liveInvoiceTotals = [...invoice.totals.values()];
  const liveProfitTotals = [...invoice.profits.values()];

  return Object.freeze({
    mode: 'legacy-source-audit-read-only',
    writesPerformed: 0,
    migrationReady: false,
    targetCompared: false,
    collections: Object.freeze(collections),
    inventory: Object.freeze({
      rollCount: finance.inventory.length,
      materialRollWarehouseCount: invTotals.size,
      totalRemainingMeters: Math.round((Object.values(warehouseMeters).reduce((a, b) => a + b, 0) + Number.EPSILON) * 10000) / 10000,
      rawNetRemainingMeters: Math.round((rawRemainingMeters + Number.EPSILON) * 10000) / 10000,
      metersByWarehouse: Object.freeze(warehouseMeters)
    }),
    sales: Object.freeze({
      invoiceCount: finance.saleCosts.length,
      activeInvoiceCount: liveInvoiceTotals.length,
      voidInvoiceCount: finance.saleCosts.filter(item => item.void).length,
      netSalesTotal: sum(liveInvoiceTotals),
      knownProfitTotal: sum(liveProfitTotals),
      incompleteProfitInvoiceIds: Object.freeze(incompleteProfitInvoiceIds)
    }),
    customerAccounts: Object.freeze({
      ledgerEntryCount: finance.customerLedger.length,
      balanceTotalsByCurrency: Object.freeze(customerBalancesByCurrency)
    }),
    purchases: Object.freeze({ invoiceCount: finance.purchases.length }),
    limitations: Object.freeze([
      'This report describes only the supplied legacy source snapshot.',
      'No target store has been written or compared.',
      'A restorable backup and explicit manager approval are required before any migration rehearsal against real data.'
    ])
  });
}

module.exports = { buildLegacyAudit };
