const NON_INVOICE_TYPES = new Set([
  "customerAccount",
  "customerOpeningBalance",
  "customerPayment",
  "customerAccountDeleted"
]);

function fail(code) {
  throw Object.assign(new Error(code), { code, status: 503 });
}

/**
 * Derive the first unused invoice number from the complete, decoded legacy
 * sales collection. Customer-ledger events share the collection but are not
 * invoices. Unknown record shapes fail closed instead of being silently
 * ignored, because doing so could cause a duplicate invoice number.
 */
export function deriveNextInvoiceNumber(sales, { maxRecords = 5000 } = {}) {
  if (!Array.isArray(sales) || !Number.isSafeInteger(maxRecords) || maxRecords < 1) {
    fail("legacy_invoice_scan_invalid");
  }
  if (sales.length > maxRecords) fail("legacy_invoice_scan_limit");

  let maximum = 0;
  let invoiceCount = 0;
  for (const sale of sales) {
    if (!sale || typeof sale !== "object" || Array.isArray(sale)) {
      fail("legacy_invoice_record_ambiguous");
    }
    if (NON_INVOICE_TYPES.has(sale.type)) continue;

    if (!Array.isArray(sale.lines) || sale.lines.length < 1) {
      fail("legacy_invoice_record_ambiguous");
    }
    const raw = String(sale.no == null ? "" : sale.no).trim();
    if (!/^\\d+$/.test(raw)) fail("legacy_invoice_number_ambiguous");
    const number = Number(raw);
    if (!Number.isSafeInteger(number) || number < 1) {
      fail("legacy_invoice_number_ambiguous");
    }
    maximum = Math.max(maximum, number);
    invoiceCount++;
  }

  if (maximum >= Number.MAX_SAFE_INTEGER) fail("legacy_invoice_counter_exhausted");
  return { nextInvoiceNumber: maximum + 1, invoiceCount, maximumInvoiceNumber: maximum };
}
