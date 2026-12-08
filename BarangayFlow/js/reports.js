// Turns report totals from the database into rows for tables, charts and CSV.
// Pure calculations only, so they are easy to test.

import { toCents } from "./finance.js";

// ["2026-09", "2026-10", "2026-11"] for the months touched by two dates.
export function monthsBetween(fromStr, toStr) {
  const out = [];
  let [y, m] = fromStr.slice(0, 7).split("-").map(Number);
  const [endY, endM] = toStr.slice(0, 7).split("-").map(Number);
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

export function monthLabel(month) {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

// A month-by-month table where every month in the range appears, even with no activity.
// series: { columnKey: [{ month, count?, total? }] }  field: which number to read for each series
export function mergeMonthly(months, series, fields = {}) {
  return months.map(month => {
    const row = { month };
    Object.entries(series).forEach(([key, list]) => {
      const hit = (list || []).find(x => x.month === month);
      const field = fields[key] || "count";
      row[key] = hit ? Number(hit[field]) : 0;
    });
    return row;
  });
}

// "37%" or "—" when there is nothing to divide by.
export function percent(part, total) {
  return total > 0 ? Math.round((part / total) * 100) + "%" : "—";
}

// Replaces database codes with readable words. Unknown codes are shown as they are.
export function relabel(items, map) {
  return (items || []).map(i => ({ ...i, label: map && map[i.label] ? map[i.label] : i.label }));
}

// Amounts from the database are pesos; charts and totals work in centavos.
export const centsOf = (amount) => toCents(amount || 0);

// Describes the active filters in words, for the export file.
export function describeFilters({ documentTypeName, concernCategoryName, purok }) {
  const parts = [];
  if (documentTypeName) parts.push("Document: " + documentTypeName);
  if (concernCategoryName) parts.push("Concern category: " + concernCategoryName);
  if (purok) parts.push("Purok: " + purok);
  return parts.length ? parts.join("; ") : "None";
}

// Flat rows for a CSV file: [{ report, group, count, amount }]
export function exportRows(report, groups) {
  return groups.map(g => ({ report, group: g.label, count: g.count ?? "", amount: g.total !== undefined ? (centsOf(g.total) / 100).toFixed(2) : "" }));
}
