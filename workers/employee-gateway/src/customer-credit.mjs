/** Pure customer-credit ledger helpers matching js/customer-accounts.js. */
function fail(code) { throw Object.assign(new Error(code), { code }); }
function parseNumber(value) {
  const normalized = String(value == null ? "" : value).trim()
    .replace(/[٠-٩۰-۹]/g, d => { const n = d.charCodeAt(0); return String(n >= 0x06f0 ? n - 0x06f0 : n - 0x0660); })
    .replace(/٫/g, ".").replace(/,/g, ".");
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) ? n : 0;
}
function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
export function normalizeCustomerKey(name) {
  return String(name == null ? "" : name).normalize("NFKC").toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/\s+/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[٠-٩۰-۹]/g, d => { const n = d.charCodeAt(0); return String(n >= 0x06f0 ? n - 0x06f0 : n - 0x0660); });
}
function saleTotals(sale) {
  let gross = 0;
  for (const line of Array.isArray(sale.lines) ? sale.lines : []) {
    if (!line || line.awaitingAllocation) continue;
    gross += parseNumber(line.q) * parseNumber(line.p);
  }
  gross = round2(gross);
  const discount = parseNumber(sale.disc);
  const net = round2(gross - discount);
  const paid = parseNumber(sale.paid);
  return { gross, discount, net, paid };
}
export function buildCustomerCreditSnapshot(sales, currentExchangeRate = 1) {
  const rows = Array.isArray(sales) ? sales : [];
  const deleted = new Set(rows.filter(x => x && x.type === "customerAccountDeleted")
    .map(x => String(x.customerKey || normalizeCustomerKey(x.cust || ""))));
  const accounts = new Map();
  function ensure(name, key, phone) {
    const cleanName = String(name || "").trim();
    const normalizedKey = String(key || normalizeCustomerKey(cleanName));
    if (!cleanName || !normalizedKey || deleted.has(normalizedKey)) return null;
    if (!accounts.has(normalizedKey)) accounts.set(normalizedKey, {
      key: normalizedKey, name: cleanName, phone: String(phone || ""),
      gross: 0, discount: 0, net: 0, invoicePaid: 0, payments: 0,
      openingBalance: 0, count: 0, latestTs: 0
    });
    const account = accounts.get(normalizedKey);
    if (phone && !account.phone) account.phone = String(phone);
    return account;
  }
  for (const record of rows) {
    if (!record || record.void || record.type === "customerAccountDeleted") continue;
    const name = String(record.cust || "").trim();
    const key = String(record.customerKey || normalizeCustomerKey(name));
    let account;
    if (record.type === "customerAccount") {
      account = ensure(name, key, record.phone);
      if (account && Number(record.ts || 0) >= account.latestTs) {
        account.latestTs = Number(record.ts || 0);
        account.name = name || account.name;
        if (record.phone) account.phone = String(record.phone);
      }
      continue;
    }
    if (record.type === "customerOpeningBalance") {
      account = ensure(name, key, record.phone);
      if (account) account.openingBalance += parseNumber(record.amount);
      continue;
    }
    if (record.type === "customerPayment") continue;
    account = ensure(name, key, record.phone);
    if (!account) continue;
    const totals = saleTotals(record);
    const fx = parseNumber(record.accountFxRate) || parseNumber(currentExchangeRate) || 1;
    account.gross += totals.gross / fx;
    account.discount += totals.discount / fx;
    account.net += totals.net / fx;
    account.invoicePaid += totals.paid / fx;
    account.count += 1;
    if (Number(record.ts || 0) >= account.latestTs) {
      account.latestTs = Number(record.ts || 0);
      account.name = name;
      if (record.phone) account.phone = String(record.phone);
    }
  }
  for (const payment of rows) {
    if (!payment || payment.void || payment.type !== "customerPayment") continue;
    const key = String(payment.customerKey || normalizeCustomerKey(payment.cust || ""));
    const account = accounts.get(key);
    if (account) account.payments += parseNumber(payment.amount);
  }
  for (const account of accounts.values()) {
    account.gross = round2(account.gross);
    account.discount = round2(account.discount);
    account.net = round2(account.net);
    account.invoicePaid = round2(account.invoicePaid);
    account.payments = round2(account.payments);
    account.openingBalance = round2(account.openingBalance);
    account.balance = Math.max(0, round2(account.openingBalance + account.net - account.invoicePaid - account.payments));
  }
  return [...accounts.values()].sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, "ar"));
}
export function buildCustomerPayment({ accountKey, amount, date, note, paymentId, actorUid, accounts, timestamp }) {
  const key = String(accountKey || "").trim();
  const id = String(paymentId || "").trim();
  if (!key) fail("customer_account_required");
  if (!/^[A-Za-z0-9_-]{8,120}$/.test(id)) fail("invalid_payment_id");
  const account = (Array.isArray(accounts) ? accounts : []).find(row => row && row.key === key);
  if (!account) fail("customer_account_not_found");
  const value = parseNumber(amount);
  if (!(value > 0)) fail("invalid_payment_amount");
  if (value > account.balance + 0.001) fail("payment_exceeds_balance");
  const payment = {
    id, type: "customerPayment", currency: "USD", customerKey: account.key,
    cust: account.name, phone: account.phone || "", amount: String(round2(value)),
    d: String(date || ""), note: String(note || "").trim(), ts: Number(timestamp || Date.now()),
    actorUid: String(actorUid || "")
  };
  return {
    record: payment,
    safeResponse: {
      paymentId: id, customerName: account.name,
      amountUsd: round2(value), remainingBalanceUsd: round2(account.balance - value)
    }
  };
}
