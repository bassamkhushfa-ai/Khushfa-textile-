'use strict';

/*
 * Converts the employee-safe keyed KAPP snapshot into the deterministic
 * operational document layout used by manager publication. Finance and
 * customer-account documents are excluded from employee writes.
 */
const { buildEmployeeStoreDocuments } = require('./employee-store-document-adapter');

function records(value, label) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') throw new Error('EMPLOYEE_KAPP_WRITE_COLLECTION_INVALID:' + label);
  return Object.entries(value).map(([id, row]) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error('EMPLOYEE_KAPP_WRITE_RECORD_INVALID:' + label + ':' + id);
    }
    return { ...row, id: row.id == null ? id : row.id };
  });
}

function createEmployeeKappWriteProjection(snapshot, storeId) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('EMPLOYEE_KAPP_WRITE_SNAPSHOT_REQUIRED');
  }
  const sales = records(snapshot.sal, 'sales').filter(sale => sale.type !== 'customerAccount').map(sale => {
    const { paid, ...header } = sale;
    return {
    ...header,
    lines: Array.isArray(sale.lines) ? sale.lines.map(({ id, c, buy, ...line }) => line) : sale.lines,
    priceEdits: Array.isArray(sale.priceEdits) ? sale.priceEdits.map(({ id, ...edit }) => edit) : sale.priceEdits
  }; });
  const inventory = records(snapshot.stk, 'inventory').map(material => {
    const { buy, cost, purchaseCost, ...safeMaterial } = material;
    return {
      ...safeMaterial,
      rolls: Array.isArray(material.rolls) ? material.rolls.map(roll => {
        const { buy: rollBuy, cost: rollCost, purchaseCost: rollPurchaseCost, ...safeRoll } = roll;
        return safeRoll;
      }) : material.rolls
    };
  });
  const collections = {
    jobs: {},
    fabs: [],
    cats: [],
    whf: [],
    whs: [],
    invg: [],
    inv: [],
    stkg: [],
    sal: sales,
    stk: inventory,
    mov: records(snapshot.mov, 'movements'),
    customerAccounts: []
  };
  const built = buildEmployeeStoreDocuments({ employee: { collections } }, storeId);
  const documents = built.documents.filter(item =>
    /^stores\/[^/]+\/(sales|inventory|movements)\//.test(item.path)
  );
  return Object.freeze({
    mode: 'employee-store-document-projection',
    storeId: built.storeId,
    readOnly: true,
    writesPerformed: 0,
    documents: Object.freeze(documents)
  });
}

module.exports = { createEmployeeKappWriteProjection, records };
