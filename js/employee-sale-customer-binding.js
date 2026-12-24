'use strict';

/* Bind an employee sale draft to an approved identity projection.
   This helper never reads legacy sal or customer ledger records. */
function bindEmployeeSaleCustomer(draft, identities, customerKey) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    throw new Error('SALE_DRAFT_REQUIRED');
  }
  if (!Array.isArray(identities)) throw new Error('CUSTOMER_IDENTITIES_REQUIRED');
  const key = String(customerKey == null ? '' : customerKey).trim();
  if (!key) throw new Error('CUSTOMER_KEY_REQUIRED');
  const matches = identities.filter(x => x && String(x.customerKey || '').trim() === key);
  if (matches.length !== 1) throw new Error(matches.length ? 'DUPLICATE_CUSTOMER_KEY' : 'CUSTOMER_NOT_AVAILABLE');
  const identity = matches[0];
  const name = String(identity.name || '').trim();
  if (!name) throw new Error('CUSTOMER_NAME_REQUIRED');
  return Object.freeze({
    ...draft,
    cust: name,
    customerKey: key,
    phone: String(identity.phone || '').trim()
  });
}

module.exports = { bindEmployeeSaleCustomer };
