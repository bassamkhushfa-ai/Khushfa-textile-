'use strict';

/* Employee-facing sofa-fabric job projection.
   Customer identity and cutting details remain; all prices, invoice totals,
   discounts, payments and delivery/payment amounts are excluded. */
const TOP_FIELDS = ['id','cust','phone','items','name','num','meters','date'];
const ITEM_FIELDS = ['name','num','meters'];

function scalar(value, label) {
  if (value !== null && !['string','number','boolean'].includes(typeof value)) {
    throw new Error('EMPLOYEE_FAB_FIELD_INVALID:' + label);
  }
  return value;
}
function projectEmployeeFabs(records) {
  if (!Array.isArray(records)) throw new Error('EMPLOYEE_FABS_REQUIRED');
  const ids = new Set();
  return records.map((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new Error('EMPLOYEE_FAB_RECORD_INVALID:' + index);
    }
    const out = {};
    for (const key of TOP_FIELDS) {
      if (!Object.hasOwn(record,key)) continue;
      if (key === 'items') {
        if (!Array.isArray(record.items)) throw new Error('EMPLOYEE_FAB_ITEMS_INVALID:' + index);
        out.items = record.items.map((item,itemIndex) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new Error('EMPLOYEE_FAB_ITEM_INVALID:' + index + ':' + itemIndex);
          }
          const projected = {};
          for (const field of ITEM_FIELDS) {
            if (Object.hasOwn(item,field)) projected[field] = scalar(item[field],field);
          }
          return Object.freeze(projected);
        });
      } else out[key] = scalar(record[key],key);
    }
    if (out.id == null || String(out.id).trim() === '' || String(out.id).includes('/')) {
      throw new Error('EMPLOYEE_FAB_ID_INVALID:' + index);
    }
    if (ids.has(String(out.id))) throw new Error('EMPLOYEE_FAB_ID_DUPLICATE:' + out.id);
    ids.add(String(out.id));
    return Object.freeze(out);
  });
}
module.exports = { TOP_FIELDS, ITEM_FIELDS, projectEmployeeFabs };
