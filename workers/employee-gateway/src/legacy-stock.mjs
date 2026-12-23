/**
 * Read-only legacy stock projection for the employee gateway.
 * Mirrors js/inventory-core.js exactly; it never mutates the supplied snapshot.
 */
function parseQuantity(value) {
  const normalized = String(value == null ? "" : value).trim()
    .replace(/[٠-٩۰-۹]/g, digit => {
      const n = digit.charCodeAt(0);
      return String(n >= 0x06f0 ? n - 0x06f0 : n - 0x0660);
    })
    .replace(/٫/g, ".")
    .replace(/,/g, ".");
  const number = Number.parseFloat(normalized);
  return Number.isFinite(number) ? number : 0;
}

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function buildLegacyStockProjection(snapshot, options = {}) {
  const data = snapshot && typeof snapshot === "object" ? snapshot : {};
  const materials = Array.isArray(data.stk) ? data.stk : [];
  const movements = Array.isArray(data.mov) ? data.mov : [];
  const sales = Array.isArray(data.sal) ? data.sal : [];
  const balances = new Map();
  const rolls = new Map();
  const orphanMovements = [];
  const orphanSaleLines = [];

  for (const material of materials) {
    if (!material || typeof material !== "object") continue;
    for (const roll of Array.isArray(material.rolls) ? material.rolls : []) {
      if (!roll || typeof roll !== "object" || !roll.id) continue;
      const key = String(material.id) + "|" + String(roll.id);
      balances.set(key, parseQuantity(roll.open));
      rolls.set(key, {
        itemId: String(material.id),
        rollId: String(roll.id),
        warehouse: String(roll.warehouse || material.warehouse || "1"),
        name: String(roll.name || "")
      });
    }
  }

  for (const movement of movements) {
    if (!movement || typeof movement !== "object") continue;
    const key = String(movement.mid || "") + "|" + String(movement.rid || "");
    if (!balances.has(key)) {
      orphanMovements.push({ id: String(movement.id || ""), itemId: String(movement.mid || ""), rollId: String(movement.rid || "") });
      continue;
    }
    const amount = parseQuantity(movement.q);
    // This is the installed application's rule: only "out" is subtracted.
    // Signed "adj" values (including negative adjustments) are added as-is.
    balances.set(key, balances.get(key) + (movement.t === "out" ? -amount : amount));
  }

  for (const sale of sales) {
    if (!sale || sale.void || (options.exceptSaleId && String(sale.id) === String(options.exceptSaleId))) continue;
    for (const line of Array.isArray(sale.lines) ? sale.lines : []) {
      if (!line || typeof line !== "object") continue;
      const key = String(line.mid || "") + "|" + String(line.rid || "");
      if (!balances.has(key)) {
        orphanSaleLines.push({ saleId: String(sale.id || ""), itemId: String(line.mid || ""), rollId: String(line.rid || "") });
        continue;
      }
      balances.set(key, balances.get(key) - parseQuantity(line.q));
    }
  }

  const rollRows = [];
  const stockByItem = {};
  const warehouseTotals = { "1": 0, "2": 0, "3": 0 };
  const negativeBalances = [];
  for (const [key, rawBalance] of balances) {
    const quantity = round2(rawBalance);
    const roll = rolls.get(key);
    const row = { ...roll, quantity };
    rollRows.push(row);
    stockByItem[row.itemId] = round2((stockByItem[row.itemId] || 0) + Math.max(0, quantity));
    if (Object.prototype.hasOwnProperty.call(warehouseTotals, row.warehouse)) {
      warehouseTotals[row.warehouse] = round2(warehouseTotals[row.warehouse] + Math.max(0, quantity));
    }
    if (quantity < -0.0001) negativeBalances.push(row);
  }

  return {
    readOnly: true,
    rolls: rollRows,
    stockByItem,
    warehouseTotals,
    diagnostics: {
      orphanMovementCount: orphanMovements.length,
      orphanMovements,
      orphanSaleLineCount: orphanSaleLines.length,
      orphanSaleLines,
      negativeBalanceCount: negativeBalances.length,
      negativeBalances
    }
  };
}
