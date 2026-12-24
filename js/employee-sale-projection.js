'use strict';

/* Explicit allowlist projection for legacy sale invoices.
   Unknown fields are intentionally dropped. This is a prototype helper,
   not a replacement for Firestore Security Rules. */

const HEADER_FIELDS = Object.freeze([
  'id', 'no', 'ts', 'd', 'cust', 'customerKey', 'phone', 'kind', 'type',
  'currency', 'disc', 'paid', 'note', 'void', 'rollerJobId'
]);
const LINE_FIELDS = Object.freeze([
  'mid', 'rid', 'name', 'num', 'roll', 'external', 'q', 'p'
]);
const PRICE_EDIT_FIELDS = Object.freeze([
  'lineIndex', 'item', 'oldPrice', 'newPrice', 'at'
]);

function copyScalarFields(source, fields) {
  const output = {};
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(source, field)) {
      const value = source[field];
      if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
        output[field] = value;
      } else {
        throw new Error('INVALID_EMPLOYEE_SALE_FIELD:' + field);
      }
    }
  }
  return output;
}

function projectEmployeeSale(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('INVALID_SALE_RECORD');
  }
  if (!Array.isArray(record.lines)) throw new Error('SALE_LINES_REQUIRED');

  const result = copyScalarFields(record, HEADER_FIELDS);
  result.lines = record.lines.map((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) {
      throw new Error('INVALID_SALE_LINE:' + index);
    }
    return copyScalarFields(line, LINE_FIELDS);
  });

  if (Object.prototype.hasOwnProperty.call(record, 'priceEdits')) {
    if (!Array.isArray(record.priceEdits)) throw new Error('INVALID_PRICE_EDIT_HISTORY');
    result.priceEdits = record.priceEdits.map((edit, index) => {
      if (!edit || typeof edit !== 'object' || Array.isArray(edit)) {
        throw new Error('INVALID_PRICE_EDIT:' + index);
      }
      return copyScalarFields(edit, PRICE_EDIT_FIELDS);
    });
  }
  return result;
}

module.exports = {
  HEADER_FIELDS,
  LINE_FIELDS,
  PRICE_EDIT_FIELDS,
  projectEmployeeSale
};
