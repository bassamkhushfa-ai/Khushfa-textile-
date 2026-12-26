'use strict';

/* Read-only adapter for the legacy KAPP.snap() shape.
   It creates employee-safe operational projections and manager-only finance
   projections. It never mutates the input snapshot or accesses production. */

const LEGACY_COLLECTIONS = Object.freeze([
  'jobs', 'fabs', 'cats', 'whs', 'whf', 'inv', 'invg',
  'stk', 'stkg', 'mov', 'sal', 'pur'
]);

const ACCOUNT_TYPES = new Set([
  'customerAccount', 'customerOpeningBalance', 'customerPayment',
  'customerAccountDeleted'
]);

const { projectEmployeeSale } = require('./employee-sale-projection');
const { projectEmployeeInventory } = require('./employee-inventory-projection');
const { projectEmployeeMovements } = require('./employee-movement-projection');
const { projectEmployeeStockGroups } = require('./employee-stock-group-projection');
const { projectEmployeeCustomerIdentity } = require('./employee-customer-identity-projection');
const { projectEmployeeJobs } = require('./employee-job-projection');
const { projectEmployeeCatalogs } = require('./employee-catalog-projection');
const { projectEmployeeFabs } = require('./employee-fabs-projection');

const FINANCE_KEYS = new Set([
  'buy', 'c', 'cost', 'costusd', 'purchasecost', 'purchaseprice',
  'purchasetotal', 'historicalcost', 'profit', 'profitusd', 'margin',
  'grossprofit', 'netprofit'
]);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeCustomerName(value) {
  return String(value == null ? '' : value).normalize('NFKC').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .replace(/\s+/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[٠-٩۰-۹]/g, d => {
      const code = d.charCodeAt(0);
      return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
    });
}

function numeric(value, code) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(code);
  return n;
}

function cleanEmployee(value, parentKey) {
  if (Array.isArray(value)) return value.map(item => cleanEmployee(item, parentKey));
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    const normalized = key.toLowerCase();
    if (FINANCE_KEYS.has(normalized)) continue;
    out[key] = cleanEmployee(child, key);
  }
  return out;
}

function normalizeLegacyCollection(value, name) {
  if (Array.isArray(value)) return clone(value);
  // KAPP.snap() exposes jobs as store.jobs, an object keyed by job ID.
  if (name === 'jobs' && value && typeof value === 'object') {
    return Object.entries(value).map(([key, record]) => {
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        throw new Error('INVALID_JOB_RECORD:' + key);
      }
      const copy = clone(record);
      if (copy.id == null) copy.id = key;
      if (String(copy.id) !== String(key)) throw new Error('JOB_KEY_ID_MISMATCH:' + key);
      return copy;
    });
  }
  throw new Error('LEGACY_COLLECTION_REQUIRED:' + name);
}

function duplicateShape(record) {
  const value = record && typeof record === 'object' ? record : {};
  const keys = Object.keys(value).sort().join(',');
  const rollIds = Array.isArray(value.rolls)
    ? value.rolls.map(roll => roll && roll.id != null ? String(roll.id) : '?').join(',')
    : 'none';
  return { keys, rollIds };
}

function countMaterialReferences(source, materialId) {
  const id = String(materialId);
  let movements = 0;
  let saleLines = 0;
  let purchaseLines = 0;
  for (const movement of source.mov || []) if (String(movement.mid) === id) movements++;
  for (const invoice of source.sal || []) {
    for (const line of Array.isArray(invoice.lines) ? invoice.lines : []) {
      if (String(line.mid) === id) saleLines++;
    }
  }
  for (const purchase of source.pur || []) {
    for (const line of Array.isArray(purchase.lines) ? purchase.lines : []) {
      if (String(line.mid) === id) purchaseLines++;
    }
  }
  return { movements, saleLines, purchaseLines };
}

function stableRecordJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableRecordJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableRecordJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function collapseExactDuplicateStockRecords(records) {
  const firstById = new Map();
  const unique = [];
  for (const record of records) {
    const id = record && record.id != null ? String(record.id) : null;
    if (id == null || !firstById.has(id)) {
      if (id != null) firstById.set(id, record);
      unique.push(record);
      continue;
    }
    // Same logical JSON record, even if object properties arrived in a
    // different order, is one legacy record. Arrays retain their order.
    // This normalization is intentionally read-only and limited to stk/stkg.
    // Conflicting values remain visible and fail safely; nothing is written back.
    if (stableRecordJson(firstById.get(id)) !== stableRecordJson(record)) unique.push(record);
  }
  return unique;
}

function assertUniqueIds(records, collection, source) {
  const firstIndexById = new Map();
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    if (!record || record.id == null || String(record.id).trim() === '') {
      throw new Error('RECORD_ID_REQUIRED:' + collection + ':' + index);
    }
    const id = String(record.id);
    if (firstIndexById.has(id)) {
      const firstIndex = firstIndexById.get(id);
      const error = ['DUPLICATE_RECORD_ID', collection, id, firstIndex, index];
      if (collection === 'stk' || collection === 'stkg') {
        const first = records[firstIndex];
        const firstShape = duplicateShape(first);
        const nextShape = duplicateShape(record);
        const same = stableRecordJson(first) === stableRecordJson(record) ? '1' : '0';
        // Metadata only: no customer, price, cost, note, or record contents are exposed.
        error.push('same=' + same);
        error.push('keys0=' + firstShape.keys);
        error.push('keys1=' + nextShape.keys);
        if (collection === 'stk') {
          const refs = countMaterialReferences(source, id);
          error.push('rolls0=' + firstShape.rollIds);
          error.push('rolls1=' + nextShape.rollIds);
          error.push('refs=' + refs.movements + ',' + refs.saleLines + ',' + refs.purchaseLines);
        }
      }
      throw new Error(error.join(':'));
    }
    firstIndexById.set(id, index);
  }
}

function adaptLegacySnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') throw new Error('SNAPSHOT_REQUIRED');
  const source = {};
  for (const name of LEGACY_COLLECTIONS) {
    source[name] = normalizeLegacyCollection(snapshot[name], name);
  }
  // Identical duplicate stock snapshots can be safely represented once in
  // memory because all movements and invoice lines reference the shared ID.
  source.stk = collapseExactDuplicateStockRecords(source.stk);
  // Stock-group rows are also legacy keyed records. Collapse only exact copies;
  // conflicting copies remain visible to assertUniqueIds and fail safely.
  source.stkg = collapseExactDuplicateStockRecords(source.stkg);
  for (const name of LEGACY_COLLECTIONS) {
    assertUniqueIds(source[name], name, source);
  }

  const materials = source.stk;
  const materialById = new Map(materials.map(m => [String(m.id), m]));
  const rollByKey = new Map();
  const rollCosts = [];
  const normalizedRolls = [];

  for (const material of materials) {
    if (material.external) continue;
    if (!Array.isArray(material.rolls)) throw new Error('MATERIAL_ROLLS_REQUIRED:' + material.id);
    const rollIds = new Set();
    for (const roll of material.rolls) {
      if (!roll || roll.id == null || String(roll.id).trim() === '') {
        throw new Error('ROLL_ID_REQUIRED:' + material.id);
      }
      const rid = String(roll.id);
      if (rollIds.has(rid)) throw new Error('DUPLICATE_ROLL_ID:' + material.id + ':' + rid);
      rollIds.add(rid);
      const key = String(material.id) + '|' + rid;
      if (rollByKey.has(key)) throw new Error('DUPLICATE_ROLL_KEY:' + key);
      const warehouse = String(roll.warehouse || material.warehouse || '1');
      const openingMeters = numeric(roll.open == null ? 0 : roll.open, 'INVALID_ROLL_OPENING:' + key);
      rollByKey.set(key, { materialId: String(material.id), rollId: rid, warehouse, openingMeters });
      normalizedRolls.push({ materialId: String(material.id), rollId: rid, warehouse, openingMeters, remainingMeters: openingMeters });
      if (roll.buy != null && roll.buy !== '') {
        rollCosts.push({ materialId: String(material.id), rollId: rid, warehouse, purchaseCostPerMeter: numeric(roll.buy, 'INVALID_ROLL_COST:' + key) });
      } else if (material.buy != null && material.buy !== '') {
        rollCosts.push({ materialId: String(material.id), rollId: rid, warehouse, purchaseCostPerMeter: numeric(material.buy, 'INVALID_MATERIAL_COST:' + material.id) });
      } else {
        throw new Error('ROLL_COST_MISSING:' + key);
      }
    }
  }

  const balanceByKey = new Map(normalizedRolls.map(r => [r.materialId + '|' + r.rollId, r]));
  for (const movement of source.mov) {
    const key = String(movement.mid) + '|' + String(movement.rid || '');
    const roll = balanceByKey.get(key);
    if (!roll) throw new Error('MOVEMENT_ROLL_NOT_FOUND:' + (movement.id || key));
    const q = numeric(movement.q, 'INVALID_MOVEMENT_QUANTITY:' + (movement.id || key));
    if (movement.t === 'in') roll.remainingMeters += q;
    else if (movement.t === 'out') roll.remainingMeters -= q;
    else if (movement.t === 'adj') roll.remainingMeters += q;
    else throw new Error('UNKNOWN_MOVEMENT_TYPE:' + (movement.id || movement.t));
  }

  const employeeSales = [];
  const managerSaleFinance = [];
  const customerLedger = [];
  const accountControlRecords = [];
  const employeeCustomerAccounts = [];
  const activeCustomerKeys = new Set();
  const pendingCustomerPayments = [];
  const deletedCustomerKeys = new Set(source.sal
    .filter(record => record && !record.void && record.type === 'customerAccountDeleted')
    .map(record => String(record.customerKey || normalizeCustomerName(record.cust || '')))
    .filter(Boolean));

  for (const record of source.sal) {
    if (ACCOUNT_TYPES.has(record.type)) {
      const customerName = String(record.cust || '').trim();
      const customerKey = String(record.customerKey || normalizeCustomerName(customerName));
      if (record.type === 'customerAccount' && !record.void && customerName && customerKey && !deletedCustomerKeys.has(customerKey)) {
        activeCustomerKeys.add(customerKey);
        employeeCustomerAccounts.push(record);
      }
      if (record.type === 'customerAccountDeleted' && !record.void) accountControlRecords.push(clone(record));
      if (record.type === 'customerOpeningBalance' && !record.void && customerName && customerKey && !deletedCustomerKeys.has(customerKey)) {
        activeCustomerKeys.add(customerKey);
        customerLedger.push({
          id: String(record.id), customerId: customerKey,
          currency: String(record.currency || 'USD'), kind: 'opening',
          amount: numeric(record.amount, 'INVALID_CUSTOMER_LEDGER_AMOUNT:' + record.id), void: false
        });
      }
      if (record.type === 'customerPayment' && !record.void && customerName && customerKey && !deletedCustomerKeys.has(customerKey)) {
        pendingCustomerPayments.push({
          id: String(record.id), customerId: customerKey,
          currency: String(record.currency || 'USD'),
          amount: numeric(record.amount, 'INVALID_CUSTOMER_LEDGER_AMOUNT:' + record.id)
        });
      }
      continue;
    }

    if (!Array.isArray(record.lines)) {
      throw new Error('UNCLASSIFIED_SAL_RECORD:' + record.id);
    }
    const linesForFinance = [];
    for (let index = 0; index < record.lines.length; index++) {
      const line = record.lines[index];
      const q = numeric(line.q, 'INVALID_SALE_QUANTITY:' + record.id + ':' + index);
      const p = numeric(line.p, 'INVALID_SALE_PRICE:' + record.id + ':' + index);
      const external = !!(line.external || (materialById.get(String(line.mid)) || {}).external);
      const c = external && (line.c == null || line.c === '')
        ? null : numeric(line.c, 'INVALID_HISTORICAL_LINE_COST:' + record.id + ':' + index);
      linesForFinance.push({
        lineIndex: index, mid: String(line.mid || ''),
        rid: String(line.rid || ''), q, p, c, external
      });

      if (!record.void && !line.external && materialById.has(String(line.mid))) {
        const key = String(line.mid) + '|' + String(line.rid || '');
        const roll = balanceByKey.get(key);
        if (!roll) throw new Error('SALE_ROLL_NOT_FOUND:' + record.id + ':' + index);
        roll.remainingMeters -= q;
      }
    }
    const discount = numeric(record.disc == null || record.disc === '' ? 0 : record.disc, 'INVALID_SALE_DISCOUNT:' + record.id);
    const customerKey = String(record.customerKey || normalizeCustomerName(record.cust || ''));
    if (!record.void && String(record.cust || '').trim() && customerKey && !deletedCustomerKeys.has(customerKey)) {
      activeCustomerKeys.add(customerKey);
      const gross = linesForFinance.reduce((sum, line) => sum + line.q * line.p, 0);
      const net = Math.round((gross - discount + Number.EPSILON) * 100) / 100;
      const paid = numeric(record.paid == null || record.paid === '' ? 0 : record.paid, 'INVALID_CUSTOMER_INVOICE_PAID:' + record.id);
      customerLedger.push({ id: String(record.id) + ':charge', customerId: customerKey, currency: 'USD', kind: 'charge', amount: net, void: false });
      if (paid > 0) customerLedger.push({ id: String(record.id) + ':invoice-paid', customerId: customerKey, currency: 'USD', kind: 'payment', amount: paid, void: false });
    }
    employeeSales.push(projectEmployeeSale(record));
    managerSaleFinance.push({
      id: String(record.id), invoiceId: String(record.id), void: !!record.void, currency: String(record.currency || 'USD'),
      discount, lines: linesForFinance
    });
  }

  for (const payment of pendingCustomerPayments) {
    if (activeCustomerKeys.has(payment.customerId)) {
      customerLedger.push({ ...payment, kind: 'payment', void: false });
    }
  }

  const privateMaterialCosts = materials.filter(m => !m.external && m.buy != null && m.buy !== '')
    .map(m => ({ materialId: String(m.id), defaultPurchaseCostPerMeter: numeric(m.buy, 'INVALID_MATERIAL_COST:' + m.id) }));

  const publicCollections = {};
  publicCollections.jobs = projectEmployeeJobs(Object.fromEntries(source.jobs.map(job => [String(job.id), job])));
  publicCollections.fabs = projectEmployeeFabs(source.fabs);
  Object.assign(publicCollections, projectEmployeeCatalogs({
    cats: source.cats, whs: source.whs, whf: source.whf,
    inv: source.inv, invg: source.invg
  }));
  publicCollections.stkg = projectEmployeeStockGroups(source.stkg);
  publicCollections.mov = projectEmployeeMovements(source.mov);
  publicCollections.stk = projectEmployeeInventory(source.stk);
  publicCollections.sal = employeeSales;
  publicCollections.customerAccounts = projectEmployeeCustomerIdentity(employeeCustomerAccounts);

  return Object.freeze({
    mode: 'legacy-kapp-snapshot-adapter',
    readOnly: true,
    writesPerformed: 0,
    sourceManifest: Object.freeze(Object.fromEntries(LEGACY_COLLECTIONS.map(name => [
      name, Object.freeze({ count: source[name].length, ids: Object.freeze(source[name].map(x => String(x.id)).sort()) })
    ]))),
    employee: Object.freeze({ collections: Object.freeze(publicCollections) }),
    managerFinance: Object.freeze({
      saleCosts: Object.freeze(managerSaleFinance),
      customerLedger: Object.freeze(customerLedger),
      accountControlRecords: Object.freeze(accountControlRecords),
      legacySal: Object.freeze(source.sal),
      legacyInventoryRecords: Object.freeze(source.stk),
      purchases: Object.freeze(source.pur),
      rollCosts: Object.freeze(rollCosts),
      materialCosts: Object.freeze(privateMaterialCosts),
      inventory: Object.freeze(normalizedRolls.map(r => Object.freeze({ ...r, remainingMeters: Math.round((r.remainingMeters + Number.EPSILON) * 10000) / 10000 })))
    })
  });
}

module.exports = { LEGACY_COLLECTIONS, adaptLegacySnapshot };
