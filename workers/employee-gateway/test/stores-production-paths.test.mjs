import test from "node:test";
import assert from "node:assert/strict";
import { createProductionStoresRefs } from "../src/stores-production-paths.mjs";

function fakeApi() {
  return { doc: (_db, ...parts) => parts.join("/") };
}

test("production path contract targets the existing inventory and nested roll layout", () => {
  const refs = createProductionStoresRefs(fakeApi(), {}, "store-a");
  assert.equal(refs.inventoryMaterial("fabric-1"), "stores/store-a/inventory/fabric-1");
  assert.equal(refs.roll("fabric-1", "roll-7"), "stores/store-a/inventory/fabric-1/rolls/roll-7");
});

test("production path contract uses the existing movement, purchase and sale paths", () => {
  const refs = createProductionStoresRefs(fakeApi(), {}, "store-a");
  assert.equal(refs.movement("move-1"), "stores/store-a/movements/move-1");
  assert.equal(refs.purchase("buy-1"), "stores/store-a/purchases/buy-1");
  assert.equal(refs.sale("sale-1"), "stores/store-a/sales/sale-1");
  assert.equal(refs.saleLine("sale-1", "line-1"), "stores/store-a/sales/sale-1/lines/line-1");
  assert.equal(refs.salePriceEdit("sale-1", "edit-1"), "stores/store-a/sales/sale-1/priceEdits/edit-1");
});

test("private cost is material-keyed and customer account path remains separate", () => {
  const refs = createProductionStoresRefs(fakeApi(), {}, "store-a");
  assert.equal(refs.privateInventoryCost("fabric-1"), "stores/store-a/privateFinanceInventory/fabric-1");
  assert.equal(refs.customerAccount("account-1"), "stores/store-a/customerAccounts/account-1");
});

test("path segments reject empty, slash-containing and traversal identifiers", () => {
  const refs = createProductionStoresRefs(fakeApi(), {}, "store-a");
  assert.throws(() => refs.roll("fabric/other", "roll-1"), { code: "invalid_material_id" });
  assert.throws(() => refs.saleLine("sale-1", "../line"), { code: "invalid_sale_line_id" });
  assert.throws(() => createProductionStoresRefs(fakeApi(), {}, ""), { code: "invalid_store_id" });
});
