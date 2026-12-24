# Employee store-sync gateway prototype

Status: prototype only; not connected to Firebase or production runtime.

- The gateway composes the store path contract with the employee projection validator.
- Employee access is deliberately limited to `sales`, `inventory`, and `movements`.
- Each employee read/write path request requires an in-memory projection that passes recursive financial-field validation.
- Sale prices and sale-price edit history remain allowed.
- Purchase costs, supplier amounts, profits, and margins are rejected.
- `customerLedger` remains excluded pending a dedicated privacy/schema review.
- `jobs` remains excluded pending photo and personal-data isolation.
- Manager-only finance paths remain available only through the manager role in this prototype.

This gateway is defense-in-depth only. A modified client can bypass it. Firestore Security Rules remain the actual authorization boundary and must independently enforce role, active membership, collection access, and forbidden-field constraints. No Firebase listeners, writes, reads, migration, or production files are changed.
