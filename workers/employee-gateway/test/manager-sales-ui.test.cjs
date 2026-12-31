const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../../../js/manager-sales.js"), "utf8");
const windowStub = {};
new Function("window", source)(windowStub);
const buildSalePayload = windowStub.KHUSHFA_MANAGER_SALES.buildSalePayload;

const catalog = {
  groups: [{ id: "curtains", name: "بالمن", active: true }],
  materials: [
    { id: "fabric-1", groupId: "curtains", name: "بالمن", number: "1", active: true },
    { id: "fabric-2", groupId: "curtains", name: "بالمن", number: "2", active: true }
  ],
  rollBalances: [
    { materialId: "fabric-1", rollId: "roll-15", available: 15, warehouse: "1" },
    { materialId: "fabric-1", rollId: "roll-10", available: 10, warehouse: "2" },
    { materialId: "fabric-2", rollId: "roll-20", available: 20, warehouse: "3" }
  ]
};

test("keeps the manually selected roll and never auto-allocates to another roll", () => {
  const result = buildSalePayload([{
    groupId: "curtains", materialId: "fabric-1", rollId: "roll-10",
    quantity: "7.5", salePrice: "4.25"
  }], catalog);
  assert.deepEqual(result, [{
    materialId: "fabric-1", rollId: "roll-10", name: "بالمن",
    num: "1", roll: "roll-10", quantity: 7.5, salePrice: 4.25
  }]);
});

test("rejects a material that does not belong to the selected group", () => {
  assert.throws(() => buildSalePayload([{
    groupId: "other", materialId: "fabric-1", rollId: "roll-15",
    quantity: 1, salePrice: 2
  }], catalog), /sale_material_group_mismatch/);
});

test("rejects a roll belonging to a different material", () => {
  assert.throws(() => buildSalePayload([{
    groupId: "curtains", materialId: "fabric-1", rollId: "roll-20",
    quantity: 1, salePrice: 2
  }], catalog), /sale_roll_not_available/);
});

test("rejects a quantity greater than the selected roll balance", () => {
  assert.throws(() => buildSalePayload([{
    groupId: "curtains", materialId: "fabric-1", rollId: "roll-10",
    quantity: 10.01, salePrice: 2
  }], catalog), /sale_quantity_exceeds_selected_roll/);
});

test("rejects inactive groups and invalid quantity or price", () => {
  const inactive = { ...catalog, groups: [{ id: "curtains", active: false }] };
  assert.throws(() => buildSalePayload([{
    groupId: "curtains", materialId: "fabric-1", rollId: "roll-15",
    quantity: 1, salePrice: 2
  }], inactive), /sale_material_group_mismatch/);
  assert.throws(() => buildSalePayload([{
    groupId: "curtains", materialId: "fabric-1", rollId: "roll-15",
    quantity: 0, salePrice: 2
  }], catalog), /invalid_sale_quantity/);
  assert.throws(() => buildSalePayload([{
    groupId: "curtains", materialId: "fabric-1", rollId: "roll-15",
    quantity: 1, salePrice: 0
  }], catalog), /invalid_sale_price/);
});


test("manager invoice history exposes deployed-schema void and restore actions", () => {
  assert.match(source, /KHUSHFA_STORES_PRODUCTION_DEPLOYED_SALE_REVERSAL/);
  assert.match(source, /data-ms-void=/);
  assert.match(source, /data-ms-restore=/);
  assert.match(source, /createDeployedSchemaSaleReversal/);
});
