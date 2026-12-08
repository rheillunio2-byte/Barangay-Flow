// Money helpers and payment summaries. Amounts are added as whole centavos
// (never as floating-point pesos) so totals are exact.
import { manilaParts } from "./schedule.js";

export const METHOD_LABELS = {
  cash: "Cash",
  gcash_manual: "GCash (manually recorded)",
  bank_transfer_manual: "Bank transfer (manually recorded)",
  other: "Other"
};

export const toCents = (amount) => Math.round(Number(amount) * 100);

export function formatMoney(cents) {
  return "₱" + (cents / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Luhn check used by payment cards. Used only to refuse card numbers typed into free text.
function luhnValid(digits) {
  let sum = 0, double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) { n *= 2; if (n > 9) n -= 9; }
    sum += n; double = !double;
  }
  return sum % 10 === 0;
}

// True for text that looks like a payment card number (15 to 19 digits that pass the Luhn check).
// 13-digit GCash references and shorter bank references are allowed.
export function looksLikeCardNumber(text) {
  const digits = String(text || "").replace(/[\s-]/g, "");
  return /^\d{15,19}$/.test(digits) && luhnValid(digits);
}

// rows: [{ amount, method, status, paid_at, service_name }]
export function summarize(rows) {
  const out = { recordedCents: 0, recordedCount: 0, voidedCents: 0, voidedCount: 0, byMethod: {}, byService: {}, byDay: {} };
  const add = (bucket, key, cents) => {
    const b = bucket[key] || (bucket[key] = { count: 0, cents: 0 });
    b.count += 1; b.cents += cents;
  };
  rows.forEach(r => {
    const cents = toCents(r.amount);
    if (r.status === "voided") { out.voidedCents += cents; out.voidedCount += 1; return; }
    out.recordedCents += cents; out.recordedCount += 1;
    add(out.byMethod, r.method, cents);
    add(out.byService, r.service_name || "Other payments", cents);
    add(out.byDay, manilaParts(new Date(r.paid_at)).dateStr, cents);
  });
  return out;
}
