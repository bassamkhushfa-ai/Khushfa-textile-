'use strict';

/*
 * Converts the already-sanitized legacy employee snapshot into the exact
 * flat Firestore document layout required by firestore.rules.candidate.
 * This is a pure, non-persistent prototype: no Firebase or storage access.
 */

const HEADER_FIELDS = new Set([
  'id', 'no', 'ts', 'd', 'cust', 'customerKey', 'phone', 'kind',
  'type', 'currency', 'disc', 'paid', 'note', 'void', 'rollerJobId'
]);
const LINE_FIELDS = new Set([
  'mid', 'rid', 'name', 'num', 'roll', 'external', 'q', 'p'
]);
const PRICE_EDIT_FIELDS = new Set(['lineIndex', 'item', 'oldPrice', 'newPrice', 'at']);
const MATERIAL_FIELDS = new Set([
  'id', 'gid', 'name', 'num', 'warehouse', 'open', 'ws', 'rt', 'min', 'external'
]);
const ROLL_FIELDS = new Set(['id', 'name', 'open', 'warehouse']);
const MOVEMENT_FIELDS = new Set(['id', 'mid', 'rid', 't', 'q', 'ts', 'd']);
const CUSTOMER_FIELDS = new Set(['id', 'customerKey', 'name', 'phone']);
const { projectEmployeeJobs } = require('./employee-job-projection');
const { projectEmployeeCatalogs } = require('./employee-catalog-projection');
const { projectEmployeeFabs } = require('./employee-fabs-projection');
const { projectEmployeeStockGroups } = require('./employee-stock-group-projection');

function assertId(value, code) {
  if (value == null || !String(value).trim() || String(value).includes('/')) {
    throw new Error(code);
  }
  return String(value);
}

function scalar(value) {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}

function exactScalarDocument(source, allowed, required, code) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error(code + ':OBJECT_REQUIRED');
  }
  for (const key of Object.keys(source)) {
    if (!allowed.has(key)) throw new Error(code + ':UNKNOWN_FIELD:' + key);
    if (!scalar(source[key])) throw new Error(code + ':NON_SCALAR_FIELD:' + key);
  }
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(source, key) || source[key] == null) {
      throw new Error(code + ':REQUIRED_FIELD:' + key);
    }
  }
  return Object.fromEntries(Object.entries(source));
}

function requireArray(value, code) {
  if (!Array.isArray(value)) throw new Error(code);
  return value;
}

function buildEmployeeStoreDocuments(adaptedSnapshot, storeId) {
  const store = assertId(storeId, 'STORE_ID_REQUIRED');
  const collections = adaptedSnapshot && adaptedSnapshot.employee &&
    adaptedSnapshot.employee.collections;
  if (!collections || typeof collections !== 'object') {
    throw new Error('EMPLOYEE_PROJECTION_REQUIRED');
  }

  const documents = [];
  const add = (path, data) => documents.push(Object.freeze({
    path: 'stores/' + store + '/' + path,
    data: Object.freeze(data)
  }));

  if (collections.jobs !== undefined) {
    const jobs = projectEmployeeJobs(collections.jobs);
    for (const [jobId, job] of Object.entries(jobs)) {
      add('jobs/' + assertId(jobId, 'JOB_ID_REQUIRED'), {
        id: jobId,
        payload: JSON.stringify(job)
      });
    }
  }

  const catalogs = projectEmployeeCatalogs({
    cats: requireArray(collections.cats, 'EMPLOYEE_CATS_REQUIRED'),
    whf: requireArray(collections.whf, 'EMPLOYEE_WHF_REQUIRED'),
    whs: requireArray(collections.whs, 'EMPLOYEE_WHS_REQUIRED'),
    invg: requireArray(collections.invg, 'EMPLOYEE_INVG_REQUIRED'),
    inv: requireArray(collections.inv, 'EMPLOYEE_INV_REQUIRED')
  });
  for (const fab of projectEmployeeFabs(requireArray(collections.fabs, 'EMPLOYEE_FABS_REQUIRED'))) {
    const id = assertId(fab.id, 'EMPLOYEE_FAB_ID_REQUIRED');
    const { items, ...header } = fab;
    const data = { ...header, id };
    for (const field of ['cust','phone','name','num','meters','date']) {
      if (Object.hasOwn(fab, field)) data[field] = fab[field];
    }
    add('fabs/' + id, data);
    (items || []).forEach((item, index) => {
      add('fabs/' + id + '/items/item-' + String(index).padStart(6, '0'), item);
    });
  }

  for (const group of projectEmployeeStockGroups(requireArray(collections.stkg, 'EMPLOYEE_STKG_REQUIRED'))) {
    const id = assertId(group.id, 'EMPLOYEE_STOCK_GROUP_ID_REQUIRED');
    add('stkg/' + id, { id, name: group.name });
  }

  for (const name of ['cats', 'whf', 'whs', 'invg', 'inv']) {
    for (const record of catalogs[name]) {
      const id = assertId(record.id, 'EMPLOYEE_CATALOG_ID_REQUIRED:' + name);
      add(name + '/' + id, record);
    }
  }

  for (const sale of requireArray(collections.sal, 'EMPLOYEE_SALES_REQUIRED')) {
    const saleId = assertId(sale && sale.id, 'SALE_ID_REQUIRED');
    const { lines, priceEdits, ...headerSource } = sale;
    const header = exactScalarDocument(
      headerSource, HEADER_FIELDS, ['id', 'no', 'ts'], 'SALE_HEADER'
    );
    if (String(header.id) !== saleId) throw new Error('SALE_ID_MISMATCH');
    add('sales/' + saleId, header);

    for (const [index, line] of requireArray(lines, 'SALE_LINES_REQUIRED').entries()) {
      const lineData = exactScalarDocument(
        line, LINE_FIELDS, ['name', 'q', 'p'], 'SALE_LINE'
      );
      add('sales/' + saleId + '/lines/line-' + String(index).padStart(6, '0'), lineData);
    }

    if (priceEdits !== undefined) {
      for (const [index, edit] of requireArray(priceEdits, 'PRICE_EDITS_REQUIRED').entries()) {
        const editData = exactScalarDocument(
          edit, PRICE_EDIT_FIELDS, ['lineIndex', 'oldPrice', 'newPrice', 'at'], 'PRICE_EDIT'
        );
        add('sales/' + saleId + '/priceEdits/edit-' + String(index).padStart(6, '0'), editData);
      }
    }
  }

  for (const material of requireArray(collections.stk, 'EMPLOYEE_INVENTORY_REQUIRED')) {
    const materialId = assertId(material && material.id, 'MATERIAL_ID_REQUIRED');
    const { rolls, ...materialSource } = material;
    const materialData = exactScalarDocument(
      materialSource, MATERIAL_FIELDS, ['id', 'name'], 'INVENTORY_MATERIAL'
    );
    if (String(materialData.id) !== materialId) throw new Error('MATERIAL_ID_MISMATCH');
    add('inventory/' + materialId, materialData);

    if (rolls !== undefined) {
      for (const [index, roll] of requireArray(rolls, 'INVENTORY_ROLLS_REQUIRED').entries()) {
        const rollId = assertId(roll && roll.id, 'ROLL_ID_REQUIRED');
        const rollData = exactScalarDocument(
          roll, ROLL_FIELDS, ['id', 'name'], 'INVENTORY_ROLL'
        );
        if (String(rollData.id) !== rollId) throw new Error('ROLL_ID_MISMATCH');
        add('inventory/' + materialId + '/rolls/' + rollId, rollData);
      }
    }
  }

  for (const movement of requireArray(collections.mov, 'EMPLOYEE_MOVEMENTS_REQUIRED')) {
    const movementId = assertId(movement && movement.id, 'MOVEMENT_ID_REQUIRED');
    const movementData = exactScalarDocument(
      movement, MOVEMENT_FIELDS, ['id', 'mid', 't', 'q'], 'MOVEMENT'
    );
    if (String(movementData.id) !== movementId) throw new Error('MOVEMENT_ID_MISMATCH');
    if (!['in', 'out', 'adj'].includes(movementData.t)) {
      throw new Error('MOVEMENT_TYPE_INVALID');
    }
    if (!Number.isFinite(Number(movementData.q))) throw new Error('MOVEMENT_QUANTITY_INVALID');
    add('movements/' + movementId, movementData);
  }

  for (const customer of requireArray(collections.customerAccounts, 'EMPLOYEE_CUSTOMERS_REQUIRED')) {
    const customerId = assertId(customer && customer.id, 'CUSTOMER_ID_REQUIRED');
    const customerData = exactScalarDocument(
      customer, CUSTOMER_FIELDS, ['id', 'customerKey', 'name'], 'CUSTOMER_IDENTITY'
    );
    if (String(customerData.id) !== customerId) throw new Error('CUSTOMER_ID_MISMATCH');
    add('customerAccounts/' + customerId, customerData);
  }

  const paths = new Set();
  for (const document of documents) {
    if (paths.has(document.path)) throw new Error('DUPLICATE_EMPLOYEE_DOCUMENT_PATH:' + document.path);
    paths.add(document.path);
  }

  return Object.freeze({
    mode: 'employee-store-document-projection',
    storeId: store,
    readOnly: true,
    writesPerformed: 0,
    documents: Object.freeze(documents)
  });
}

module.exports = { buildEmployeeStoreDocuments };
