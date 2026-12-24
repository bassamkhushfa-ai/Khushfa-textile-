# Employee stock movement projection audit

Status: prototype only. This projection is not yet connected to production runtime or Firestore.

## Legacy source review

Reviewed `js/measurement-app.js`:
- Stock movements are created with `id`, `mid`, `rid`, `t`, `q`, `ts`, `d`, and `note`.
- Supported movement types are `in` (incoming stock), `out` (stock removal), and `adj` (signed inventory-count adjustment).
- Notes are free text. Incoming purchase movements can include supplier names and invoice references, so free-text notes are deliberately omitted from the employee projection.
- Purchase-cost fields and arbitrary unknown properties are never copied.

## Projection and balance behavior

`js/employee-movement-projection.js` retains only movement identifiers, material/roll references, movement type, quantity, and date/timestamp. It validates movement type and numeric quantity.

The legacy snapshot adapter now projects `mov` using this allowlist. Its dry-run stock calculation applies `adj` as a signed delta, matching the legacy inventory adjustment flow where the quantity is the difference between actual and calculated stock. This prevents negative corrections from being misclassified as positive incoming stock or rejected as unknown.

## Boundaries

- No production code, Firestore rules, live records, or user data were changed.
- This remains a read-only prototype and does not establish a security boundary.
- Employee access to groups, customer accounts, jobs, photos, and other collections still requires separate field-level/privacy review.
