'use strict';

/* Pure calculations over explicitly normalized fixture data.
   No Firebase, localStorage, network, or production-data access. */

function finiteNumber(value, code) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(code);
  return number;
}

function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function sumBy(items, keyFn, valueFn) {
  const result = new Map();
  for (const item of items) {
    const key = String(keyFn(item));
    const value = finiteNumber(valueFn(item), 'NON_FINITE_AMOUNT');
    result.set(key, round((result.get(key) || 0) + value, 4));
  }
  return result;
}

function compareMaps(left, right, code) {
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
  return keys.flatMap(key => {
    const a = round(left.get(key) || 0, 4);
    const b = round(right.get(key) || 0, 4);
    return a === b ? [] : [{ key, source: a, target: b, code }];
  });
}

function inventoryTotals(rolls) {
  if (!Array.isArray(rolls)) throw new Error('ROLLS_REQUIRED');
  return sumBy(rolls, roll => {
    if (roll.materialId == null || roll.rollId == null || roll.warehouse == null) {
      throw new Error('INVENTORY_IDENTITY_REQUIRED');
    }
    return [roll.materialId, roll.rollId, roll.warehouse].join('|');
  }, roll => roll.remainingMeters);
}

function invoiceTotals(invoices) {
  if (!Array.isArray(invoices)) throw new Error('INVOICES_REQUIRED');
  const totals = new Map();
  const profits = new Map();
  const profitCompleteness = new Map();
  for (const invoice of invoices) {
    if (invoice && invoice.void) continue;
    if (!invoice || invoice.id == null || !Array.isArray(invoice.lines)) {
      throw new Error('INVALID_INVOICE');
    }
    let total = 0;
    let profit = 0;
    let complete = true;
    for (const line of invoice.lines) {
      const q = finiteNumber(line.q, 'INVALID_LINE_QUANTITY');
      const p = finiteNumber(line.p, 'INVALID_LINE_PRICE');
      if (q < 0) throw new Error('NEGATIVE_LINE_QUANTITY');
      total += q * p;
      if (line.external) {
        complete = false;
        continue;
      }
      const c = finiteNumber(line.c, 'INVALID_HISTORICAL_LINE_COST');
      profit += q * (p - c);
    }
    const discount = finiteNumber(invoice.discount == null ? 0 : invoice.discount, 'INVALID_INVOICE_DISCOUNT');
    if (discount < 0) throw new Error('NEGATIVE_INVOICE_DISCOUNT');
    totals.set(String(invoice.id), round(total - discount, 2));
    profits.set(String(invoice.id), round(profit - discount, 2));
    profitCompleteness.set(String(invoice.id), complete);
  }
  return { totals, profits, profitCompleteness };
}

function customerBalances(entries) {
  if (!Array.isArray(entries)) throw new Error('CUSTOMER_LEDGER_REQUIRED');
  const balances = sumBy(entries, entry => {
    if (entry.customerId == null || entry.currency == null) throw new Error('CUSTOMER_LEDGER_IDENTITY_REQUIRED');
    return [entry.customerId, entry.currency].join('|');
  }, entry => {
    const amount = finiteNumber(entry.amount, 'INVALID_CUSTOMER_LEDGER_AMOUNT');
    if (!['opening', 'charge', 'adjustment', 'payment'].includes(entry.kind)) {
      throw new Error('UNKNOWN_CUSTOMER_LEDGER_KIND');
    }
    if (entry.void) return 0;
    return entry.kind === 'payment' ? -amount : amount;
  });
  for (const [key, value] of balances.entries()) balances.set(key, Math.max(0, round(value, 2)));
  return balances;
}

function reconcileFinancials(source, target, tolerance = 0.0001) {
  if (!source || !target) throw new Error('FINANCIAL_SNAPSHOTS_REQUIRED');
  const mismatches = [];
  const invA = inventoryTotals(source.rolls);
  const invB = inventoryTotals(target.rolls);
  mismatches.push(...compareMaps(invA, invB, 'INVENTORY_METERS_MISMATCH'));

  const salesA = invoiceTotals(source.sales);
  const salesB = invoiceTotals(target.sales);
  mismatches.push(...compareMaps(salesA.totals, salesB.totals, 'INVOICE_TOTAL_MISMATCH'));
  mismatches.push(...compareMaps(salesA.profits, salesB.profits, 'HISTORICAL_PROFIT_MISMATCH'));
  const profitKeys = [...new Set([...salesA.profitCompleteness.keys(), ...salesB.profitCompleteness.keys()])].sort();
  for (const key of profitKeys) {
    if (salesA.profitCompleteness.get(key) !== salesB.profitCompleteness.get(key)) {
      mismatches.push({ key, source: salesA.profitCompleteness.get(key), target: salesB.profitCompleteness.get(key), code: 'PROFIT_COMPLETENESS_MISMATCH' });
    }
  }

  const customersA = customerBalances(source.customerLedger);
  const customersB = customerBalances(target.customerLedger);
  mismatches.push(...compareMaps(customersA, customersB, 'CUSTOMER_BALANCE_MISMATCH'));

  const withinTolerance = mismatches.filter(item =>
    Math.abs(item.source - item.target) > tolerance
  );
  return Object.freeze({
    mode: 'normalized-fixture-financial-check',
    writesPerformed: 0,
    passed: withinTolerance.length === 0,
    tolerance,
    mismatches: withinTolerance
  });
}

module.exports = { inventoryTotals, invoiceTotals, customerBalances, reconcileFinancials };
