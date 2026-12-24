# Employee stock groups projection audit

Status: prototype only.

The legacy stock-group UI creates and edits groups as records containing `id` and `name`. The employee projection retains only these two fields, validates non-empty values, and rejects duplicate IDs. Unknown or nested fields are dropped. The legacy snapshot adapter now uses this allowlist for employee `stkg` data.

This does not modify production runtime, Firestore rules, or existing user data. The projection is not a security boundary; Firestore Rules and authenticated store membership checks remain mandatory before integration.
