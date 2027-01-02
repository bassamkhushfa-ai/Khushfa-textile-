/**
 * Pure serializer for the currently published stores inventory schema.
 *
 * This is intentionally a planning/validation layer only. It emits only fields
 * accepted by the production rules supplied for inventory, nested rolls and
 * movements. It performs no Firestore writes and does not add balance,
 * revision, cost, or workflow fields that production rules currently reject.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;

function id(value, code) {
  const result = String(value ?? "").trim();
  if (!result || result.length > 120 || result.includes("/") || result === "." || result === "..") fail(code);
  return result;
}
function scalar(value, code) {
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) return value;
  fail(code);
}
function quantity(value, code) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 1000000) fail(code);
  return round2(n);
}

/**
 * Plans one fresh material and its rolls for stores/{storeId}/inventory.
 * No historical stock, sales, purchases, or measurements are read/imported.
 */
export function planProductionOpeningInventory({ material, rolls, stocktakeId, date } = {}) {
  const materialId = id(material?.id, "invalid_material_id");
  const groupId = id(material?.groupId, "invalid_material_group_id");
  if (groupId.length > 80) fail("invalid_material_group_id");
  const name = String(material?.name ?? "").trim();
  if (!name || name.length > 160) fail("invalid_material_name");
  if (!Array.isArray(rolls) || !rolls.length || rolls.length > 40) fail("invalid_opening_rolls");
  const seen = new Set();
  const movements = [];
  const rollDocuments = [];
  let total = 0;
  for (const roll of rolls) {
    const rollId = id(roll?.id, "invalid_roll_id");
    if (seen.has(rollId)) fail("duplicate_roll_id");
    seen.add(rollId);
    const rollName = String(roll?.name ?? "").trim();
    if (!rollName || rollName.length > 120) fail("invalid_roll_name");
    const open = quantity(roll?.quantity, "invalid_roll_opening_quantity");
    const warehouse = roll?.warehouse == null || roll.warehouse === "" ? null : String(roll.warehouse);
    if (warehouse !== null && !["1", "2", "3"].includes(warehouse)) fail("invalid_roll_warehouse");
    rollDocuments.push(Object.freeze({
      id: rollId, name: rollName, open,
      ...(warehouse === null ? {} : { warehouse })
    }));
    const movementId = id("opening_" + id(stocktakeId, "invalid_stocktake_id") + "_" + rollId, "invalid_movement_id");
    movements.push(Object.freeze({
      id: movementId, mid: materialId, rid: rollId, t: "in",
      q: open, ts: scalar(date?.timestamp, "invalid_movement_timestamp"),
      d: String(date?.day ?? "").trim()
    }));
    total = round2(total + open);
  }
  if (!movements.every(item => item.d && item.d.length <= 20)) fail("invalid_movement_date");
  const materialDocument = {
    id: materialId,
    gid: groupId,
    name,
    num: scalar(material.number ?? null, "invalid_material_number"),
    warehouse: scalar(material.warehouse ?? null, "invalid_material_warehouse"),
    open: total,
    ws: scalar(material.ws ?? null, "invalid_material_ws"),
    rt: scalar(material.rt ?? null, "invalid_material_rt"),
    min: scalar(material.min ?? null, "invalid_material_min"),
    external: scalar(material.external ?? false, "invalid_material_external")
  };
  return Object.freeze({
    material: Object.freeze(materialDocument),
    rolls: Object.freeze(rollDocuments),
    movements: Object.freeze(movements)
  });
}

export function hasOnlyProductionInventoryFields(document, kind) {
  const fields = {
    material: ["id", "gid", "name", "num", "warehouse", "open", "ws", "rt", "min", "external"],
    roll: ["id", "name", "open", "warehouse"],
    movement: ["id", "mid", "rid", "t", "q", "ts", "d"]
  }[kind];
  return !!fields && document && typeof document === "object" &&
    Object.keys(document).every(key => fields.includes(key));
}
