/**
 * Read-only preview of legacy KAPP inventory for the shared-workspace model.
 * This module performs no Firestore or localStorage writes.
 */
export function buildLegacyInventoryPreview(snapshot) {
  const data = snapshot && typeof snapshot === "object" ? snapshot : {};
  const materials = Array.isArray(data.stk) ? data.stk : [];
  const groups = Array.isArray(data.stkg) ? data.stkg : [];
  const movements = Array.isArray(data.mov) ? data.mov : [];
  const sales = Array.isArray(data.sal) ? data.sal : [];
  const groupIds = new Set(groups.map(x => String(x && x.id || "")));
  const issues = [];
  const items = [];
  const itemSourceById = new Map(materials.filter(x => x && typeof x === "object").map(x => [String(x.id || ""), x]));
  const salePriceAudit = [];
  const partitionBalances = new Map();
  const rollKeys = new Set();
  const globalRollIds = new Map();
  const materialIds = new Set();

  function quantity(value) {
    const normalized = String(value == null ? "" : value).trim()
      .replace(/[٠-٩۰-۹]/g, d => {
        const n = d.charCodeAt(0);
        return String(n >= 0x06f0 ? n - 0x06f0 : n - 0x0660);
      }).replace(/٫/g, ".").replace(/,/g, ".");
    const n = Number(normalized);
    return Number.isFinite(n) ? n : NaN;
  }

  for (const material of materials) {
    if (!material || typeof material !== "object" || material.external) continue;
    const itemId = String(material.id || "");
    if (!itemId) { issues.push({code:"material_missing_id"}); continue; }
    if (materialIds.has(itemId)) issues.push({code:"duplicate_material_id",itemId});
    materialIds.add(itemId);
    if (!groupIds.has(String(material.gid || ""))) {
      issues.push({code:"group_missing",itemId,groupId:String(material.gid || "")});
    }
    const rolls = Array.isArray(material.rolls) ? material.rolls : [];
    if (!rolls.length) {
      issues.push({code:"material_without_rolls",itemId});
      continue;
    }
    const mappedRolls = [];
    for (const roll of rolls) {
      if (!roll || typeof roll !== "object" || !roll.id) {
        issues.push({code:"roll_missing_id",itemId});
        continue;
      }
      const rollId = String(roll.id);
      const key = itemId + "|" + rollId;
      if (rollKeys.has(key)) issues.push({code:"duplicate_roll_id",itemId,rollId});
      rollKeys.add(key);
      if (globalRollIds.has(rollId) && globalRollIds.get(rollId) !== itemId) {
        issues.push({code:"duplicate_roll_id_across_materials",itemId,rollId,otherItemId:globalRollIds.get(rollId)});
      } else {
        globalRollIds.set(rollId,itemId);
      }
      const warehouse = String(roll.warehouse || material.warehouse || "1");
      if (!["1","2","3"].includes(warehouse)) {
        issues.push({code:"invalid_roll_warehouse",itemId,rollId,warehouse});
      }
      const opening = quantity(roll.open);
      if (!Number.isFinite(opening) || opening < 0) {
        issues.push({code:"invalid_opening_quantity",itemId,rollId});
        continue;
      }
      mappedRolls.push({
        id:rollId,
        name:String(roll.name || ""),
        warehouse,
        opening,
        quantity:opening
      });
    }
    items.push({
      id:itemId,
      name:String(material.name || ""),
      groupId:String(material.gid || ""),
      sku:String(material.num || ""),
      wholesalePriceUsd:String(material.ws == null ? "" : material.ws),
      retailPriceUsd:String(material.rt == null ? "" : material.rt),
      rolls:mappedRolls
    });
  }

  const rollLookup = new Map();
  for (const item of items) for (const roll of item.rolls) {
    rollLookup.set(item.id + "|" + roll.id, roll);
  }
  for (const movement of movements) {
    if (!movement || typeof movement !== "object") continue;
    const key = String(movement.mid || "") + "|" + String(movement.rid || "");
    const roll = rollLookup.get(key);
    if (!roll) {
      issues.push({code:"movement_roll_missing",materialId:String(movement.mid || ""),rollId:String(movement.rid || "")});
      continue;
    }
    if (movement.t !== "in" && movement.t !== "out") {
      issues.push({code:"invalid_movement_type",materialId:String(movement.mid || ""),rollId:String(movement.rid || ""),movementType:String(movement.t || "")});
      continue;
    }
    const amount = quantity(movement.q);
    if (!Number.isFinite(amount) || amount < 0) {
      issues.push({code:"invalid_movement_quantity",materialId:rollLookup.get(key) && String(movement.mid),rollId:String(movement.rid)});
      continue;
    }
    roll.quantity += movement.t === "out" ? -amount : amount;
  }
  for (const sale of sales) {
    if (!sale || sale.void || !Array.isArray(sale.lines)) continue;
    for (const line of sale.lines) {
      if (!line || line.external) continue;
      const itemId = String(line.mid || "");
      const rollId = String(line.rid || "");
      const roll = rollLookup.get(itemId + "|" + rollId);
      if (!roll) {
        issues.push({code:"sale_line_roll_missing",saleId:String(sale.id || ""),materialId:itemId,rollId});
        continue;
      }
      const amount = quantity(line.q);
      if (!Number.isFinite(amount) || amount <= 0) {
        issues.push({code:"invalid_sale_quantity",saleId:String(sale.id || ""),materialId:itemId,rollId});
        continue;
      }
      roll.quantity -= amount;
    }
  }

  for (const sale of sales) {
    if (!sale || sale.void || !Array.isArray(sale.lines) ||
        sale.type === "customerAccount" || sale.type === "customerOpeningBalance" || sale.type === "customerPayment") continue;
    const fx = quantity(sale.accountFxRate);
    for (let index = 0; index < sale.lines.length; index++) {
      const line = sale.lines[index];
      if (!line || line.external) continue;
      const item = itemSourceById.get(String(line.mid || ""));
      let status = "match";
      let expectedSyp = null;
      const actualSyp = quantity(line.p);
      if (!item) status = "material_missing";
      else if (!Number.isFinite(fx) || fx <= 0) status = "missing_invoice_exchange_rate";
      else {
        const primary = quantity(sale.kind === "ws" ? item.ws : item.rt);
        const fallback = quantity(sale.kind === "ws" ? item.rt : item.ws);
        const catalogUsd = Number.isFinite(primary) && primary > 0 ? primary : fallback;
        if (!Number.isFinite(catalogUsd) || catalogUsd < 0 || catalogUsd === 0) status = "catalog_sale_price_missing";
        else if (!Number.isFinite(actualSyp) || actualSyp < 0) status = "invalid_invoice_line_price";
        else {
          expectedSyp = Math.round((catalogUsd * fx + Number.EPSILON) * 100) / 100;
          if (Math.abs(expectedSyp - actualSyp) > 0.01) status = "price_differs_from_catalog_snapshot";
        }
      }
      const audit = {
        saleId:String(sale.id || ""),
        saleNo:String(sale.no || ""),
        lineIndex:index,
        itemId:String(line.mid || ""),
        rollId:String(line.rid || ""),
        exchangeRate:Number.isFinite(fx) && fx > 0 ? fx : null,
        catalogPriceUsd: item ? (sale.kind === "ws" ? item.ws : item.rt) : null,
        expectedPriceSyp:expectedSyp,
        storedPriceSyp:Number.isFinite(actualSyp) ? actualSyp : null,
        status
      };
      salePriceAudit.push(audit);
      if (status !== "match") issues.push({code:status,saleId:audit.saleId,itemId:audit.itemId,lineIndex:index});
    }
  }

  for (const item of items) for (const roll of item.rolls) {
    roll.quantity = Math.round((roll.quantity + Number.EPSILON) * 100) / 100;
    if (roll.quantity < -0.0001) {
      issues.push({code:"negative_roll_balance",itemId:item.id,rollId:roll.id,quantity:roll.quantity});
    }
    const partitionId = "warehouse_" + roll.warehouse;
    if (!partitionBalances.has(partitionId)) partitionBalances.set(partitionId,{warehouse:roll.warehouse,balances:{}});
    partitionBalances.get(partitionId).balances[roll.id] = roll.quantity;
  }

  const previewPartitions = [...partitionBalances.entries()].map(([id,value]) => ({
    id, warehouse:value.warehouse, balances:value.balances
  }));
  const saleCount = sales.filter(s => s && !s.void && Array.isArray(s.lines)).length;
  return {
    readOnly:true,
    counts:{
      sourceMaterials:materials.length,
      mappedMaterials:items.length,
      mappedRolls:items.reduce((n,item)=>n+item.rolls.length,0),
      sourceMovements:movements.length,
      activeSales:saleCount,
      partitions:previewPartitions.length,
      issues:issues.length
    },
    items,
    partitions:previewPartitions,
    issues,
    salePriceAudit,
    priceAuditCounts:{checked:salePriceAudit.length,matches:salePriceAudit.filter(x=>x.status==="match").length,review:salePriceAudit.filter(x=>x.status!=="match").length},
    requiresPriceCurrencyReview:salePriceAudit.some(x=>x.status!=="match"),
    note:"Legacy wholesale/retail prices are stored in USD while sale invoice line prices are stored in SYP. Exchange-rate reconciliation is required before sale migration."
  };
}
