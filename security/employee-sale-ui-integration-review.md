# Employee sale UI integration review

## Findings from the current legacy sale screen

The legacy sale screen is not safe to expose directly to an employee session yet:

- The wholesale customer picker calls `skAccountRows()`, which is derived from the mixed legacy `skSal` collection.
- Customer selection also searches raw `skSal` invoices for the latest phone and invoice kind.
- The sale form renders the invoice profit element (`skProfit`) and calls `skSaleProfit()`.
- The same navigation/runtime exposes customer accounts, payments, purchases, reports, and manager settings in the same application shell.
- Saving a legacy sale invoice writes the purchase-cost field `c` into each invoice line, even though the employee projection later removes it.

Therefore, merely replacing the customer dropdown is not sufficient. The employee runtime must be a separately gated role-specific view and must receive only projected store collections. The manager's current screen must remain unchanged.

## Safe prototype now available

- `employee-customer-picker.js` validates identity-only records and rejects unknown/financial fields.
- `employee-sale-customer-binding.js` binds a selected registered customer by stable `customerKey`, returning only customer name, key, and phone on the sale draft.
- The employee store gateway permits read-only access to the identity-only `customerAccounts` collection and denies employee writes.
- Sale projection retains `customerKey` while excluding line purchase costs.

## Remaining work before UI integration

1. Build a role-specific employee sale view that does not import the manager's legacy account, purchase, report, or profit UI.
2. Load customer choices only from the store-scoped projected `customerAccounts` collection.
3. Save invoices with `customerKey` and operational sale fields through a dedicated employee write contract; never write the legacy `sal` collection or expose line cost fields.
4. Confirm Firestore rules validate the exact sale and identity schemas, active membership, and store scope.
5. Test the employee UI and Firestore emulator end-to-end before any production integration.

No production files, existing records, Firebase configuration, or production rules were changed.
