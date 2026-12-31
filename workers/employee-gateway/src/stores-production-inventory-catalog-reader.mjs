/**
 * Read-only compatibility catalog for the currently deployed inventory schema.
 *
 * The deployed rules allow inventory/{materialId}, nested rolls and movements,
 * but do not allow materialGroups/materials metadata collections. This adapter
 * therefore derives group identity and prices only from the allowed inventory
 * document. The legacy field mapping ws -> wholesalePrice and rt -> retailPrice
 * is confirmed by the manager opening-stocktake UI. Group display names remain
 * the stored gid until a permitted group-name source exists.
 *
 * No writes, legacy users/* reads, sales, purchases, or historical imports.
 */
import { createProductionStoresInventoryReader } from "./stores-production-inventory-reader.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const positivePriceOrNull = value => {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

export function createProductionStoresInventoryCatalogReader(api, db, session) {
  if (!session || session.role !== "manager" || session.emailVerified !== true ||
      typeof session.uid !== "string" || !session.uid.trim() ||
      typeof session.storeId !== "string" || !session.storeId.trim()) {
    fail("verified_active_store_manager_required");
  }

  const inventoryReader = createProductionStoresInventoryReader(api, db, session);

  async function listCatalog() {
    const inventory = await inventoryReader.listInventory();
    const groupsById = new Map();
    const materials = [];
    const rollBalances = [];

    for (const item of inventory) {
      const groupId = String(item.groupId ?? "").trim();
      if (!groupId) fail("production_inventory_group_id_missing");

      if (!groupsById.has(groupId)) {
        // This is an identifier fallback, not a claim that gid is a friendly name.
        groupsById.set(groupId, Object.freeze({
          id: groupId,
          groupId,
          name: groupId,
          active: true,
          nameSource: "stored-group-id"
        }));
      }

      const wholesalePrice = positivePriceOrNull(item.ws);
      const retailPrice = positivePriceOrNull(item.rt);
      const rolls = item.rolls || [];

      materials.push(Object.freeze({
        id: item.materialId,
        materialId: item.materialId,
        groupId,
        groupName: groupId,
        groupNameSource: "stored-group-id",
        name: item.name,
        number: item.number || "",
        wholesalePrice,
        retailPrice,
        unit: "m",
        active: true,
        external: item.external === true,
        available: item.available,
        rollCount: rolls.length,
        rolls
      }));

      for (const roll of rolls) {
        rollBalances.push(Object.freeze({
          materialId: item.materialId,
          rollId: roll.rollId,
          available: roll.available,
          warehouse: roll.warehouse
        }));
      }
    }

    const groups = [...groupsById.values()].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    );
    materials.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }) ||
      a.number.localeCompare(b.number, undefined, { numeric: true }) ||
      a.materialId.localeCompare(b.materialId)
    );

    return Object.freeze({
      groups: Object.freeze(groups),
      materials: Object.freeze(materials),
      rollBalances: Object.freeze(rollBalances),
      source: "deployed-inventory-schema",
      limitations: Object.freeze([
        "group-display-names-unavailable",
        "prices-missing-when-ws-or-rt-are-empty-or-invalid"
      ])
    });
  }

  return Object.freeze({ listCatalog });
}
