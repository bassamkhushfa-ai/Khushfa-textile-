/**
 * Path contract for the currently published stores Firestore layout.
 *
 * This module deliberately builds document references only. It does not
 * prescribe document fields or authorize writes; those must match the
 * production Firestore validators and be tested separately.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };

function segment(value, code) {
  const id = String(value ?? "").trim();
  if (!id || id.length > 120 || id.includes("/") || id === "." || id === "..") fail(code);
  return id;
}

export function createProductionStoresRefs(api, db, storeId) {
  if (!api || typeof api.doc !== "function" || !db) fail("firestore_api_missing_doc");
  const sid = segment(storeId, "invalid_store_id");
  const root = ["stores", sid];
  const doc = (...parts) => api.doc(db, ...root, ...parts);
  return Object.freeze({
    inventoryMaterial: materialId => doc("inventory", segment(materialId, "invalid_material_id")),
    roll: (materialId, rollId) => doc(
      "inventory", segment(materialId, "invalid_material_id"),
      "rolls", segment(rollId, "invalid_roll_id")
    ),
    movement: movementId => doc("movements", segment(movementId, "invalid_movement_id")),
    purchase: purchaseId => doc("purchases", segment(purchaseId, "invalid_purchase_id")),
    sale: saleId => doc("sales", segment(saleId, "invalid_sale_id")),
    saleLine: (saleId, lineId) => doc(
      "sales", segment(saleId, "invalid_sale_id"),
      "lines", segment(lineId, "invalid_sale_line_id")
    ),
    salePriceEdit: (saleId, editId) => doc(
      "sales", segment(saleId, "invalid_sale_id"),
      "priceEdits", segment(editId, "invalid_price_edit_id")
    ),
    privateInventoryCost: materialId => doc(
      "privateFinanceInventory", segment(materialId, "invalid_cost_material_id")
    ),
    customerAccount: accountId => doc("customerAccounts", segment(accountId, "invalid_customer_account_id"))
  });
}
