/**
 * Development candidate for a fresh opening stocktake using the proposed
 * balance-guarded nested-roll schema. It is not compatible with the currently
 * deployed production rules until the approved field delta is reviewed there.
 *
 * The opening amount initializes both open and available; it deliberately does
 * NOT also create an "in" movement, which would double-count opening stock.
 * Private costs remain in the manager-only material-keyed finance document.
 */
import { planOpeningRollCost } from "./roll-cost-ledger.mjs";
import { planProductionOpeningInventory } from "./stores-production-stock-schema.mjs";

const fail = code => { throw Object.assign(new Error(code), { code }); };
const validSession = session => !!session &&
  session.role === "manager" && session.emailVerified === true &&
  typeof session.uid === "string" && !!session.uid.trim() &&
  typeof session.email === "string" && !!session.email.trim() &&
  typeof session.storeId === "string" && !!session.storeId.trim();

export function createProductionOpeningStocktake(api, db, session) {
  if (!validSession(session)) fail("verified_active_store_manager_required");
  if (!api || !db || typeof api.doc !== "function" ||
      typeof api.runTransaction !== "function" || typeof api.serverTimestamp !== "function") {
    fail("firestore_api_missing_required_method");
  }
  const storeId = session.storeId.trim();
  const root = ["stores", storeId];
  const catalogMaterialRef = materialId => api.doc(db, ...root, "materials", materialId);
  const catalogGroupRef = groupId => api.doc(db, ...root, "materialGroups", groupId);
  const materialRef = materialId => api.doc(db, ...root, "inventory", materialId);
  const rollRef = (materialId, rollId) => api.doc(
    db, ...root, "inventory", materialId, "rolls", rollId
  );
  const privateCostRef = materialId => api.doc(
    db, ...root, "privateFinanceInventory", materialId
  );

  async function createOpeningStocktake({ material, rolls, stocktakeId } = {}) {
    const groupId = String(material?.groupId ?? "").trim();
    if (!groupId || groupId.length > 80 || groupId.includes("/") || groupId === "." || groupId === "..") {
      fail("opening_catalog_group_required");
    }
    const normalizedMaterial = {
      ...material, groupId, number: String(material?.number ?? "")
    };
    const plan = planProductionOpeningInventory({
      material: normalizedMaterial, rolls, stocktakeId,
      date: { timestamp: 0, day: "opening" }
    });
    const mRef = materialRef(plan.material.id);
    const catalogRef = catalogMaterialRef(plan.material.id);
    const groupRef = catalogGroupRef(groupId);
    const cRef = privateCostRef(plan.material.id);
    const rRefs = plan.rolls.map(roll => rollRef(plan.material.id, roll.id));
    const costs = {};
    for (let i = 0; i < rolls.length; i++) {
      const unitCost = Number(rolls[i]?.unitCost);
      if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 100000000) {
        fail("opening_unit_cost_required");
      }
      const cost = planOpeningRollCost({ quantity: plan.rolls[i].open, unitCost });
      costs[plan.rolls[i].id] = Object.freeze({
        quantity: cost.quantity,
        remainingCostValue: cost.remainingCostValue,
        averageUnitCost: cost.averageUnitCost,
        revision: cost.revision
      });
    }
    const refs = [mRef, ...rRefs, cRef];
    return api.runTransaction(db, async transaction => {
      const [catalogSnap, groupSnap, ...existingSnapshots] = await Promise.all([
        transaction.get(catalogRef), transaction.get(groupRef),
        ...refs.map(ref => transaction.get(ref))
      ]);
      if (!catalogSnap.exists() || !groupSnap.exists() || groupSnap.data().active !== true) {
        fail("opening_catalog_material_not_found");
      }
      const catalog = catalogSnap.data();
      if (catalog.materialId !== plan.material.id || catalog.groupId !== groupId ||
          catalog.name !== plan.material.name || catalog.number !== normalizedMaterial.number) {
        fail("opening_catalog_material_mismatch");
      }
      if (existingSnapshots.some(snapshot => snapshot.exists())) fail("opening_material_or_roll_already_exists");
      transaction.set(mRef, plan.material);
      for (let i = 0; i < rRefs.length; i++) transaction.set(rRefs[i], {
        ...plan.rolls[i],
        available: plan.rolls[i].open,
        revision: 1,
        lastMovementId: ""
      });
      transaction.set(cRef, {
        materialId: plan.material.id,
        rolls: costs,
        updatedAt: api.serverTimestamp(),
        updatedBy: session.uid
      });
      return Object.freeze({
        materialId: plan.material.id,
        rollIds: Object.freeze(plan.rolls.map(roll => roll.id)),
        totalOpeningQuantity: plan.material.open
      });
    });
  }

  return Object.freeze({ createOpeningStocktake });
}
