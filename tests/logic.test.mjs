// Run with:  node --test tests/logic.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  manilaParts, formatTime12, formatDateLong, addBusinessDays, bookingRange,
  isOfficeOpen, closedReason, describeOfficeHours, dayAndMonth
} from "../BarangayFlow/js/schedule.js";
import { detectType, safeFileName, checkFile, MAX_BYTES } from "../BarangayFlow/js/files.js";

const weekdays = [0, 1, 2, 3, 4, 5, 6].map(d => ({
  weekday: d, is_open: d >= 1 && d <= 5, open_time: "08:00:00", close_time: "17:00:00",
  break_start: "12:00:00", break_end: "13:00:00"
}));

test("manilaParts uses Philippine time, not UTC", () => {
  // 2026-11-27 17:30 UTC is already 2026-11-28 01:30 in Manila (a Saturday)
  const p = manilaParts(new Date("2026-11-27T17:30:00Z"));
  assert.equal(p.dateStr, "2026-11-28"); assert.equal(p.weekday, 6); assert.equal(p.minutes, 90);
});
test("formatTime12", () => {
  assert.equal(formatTime12("00:00:00"), "12:00 AM"); assert.equal(formatTime12("08:30:00"), "8:30 AM");
  assert.equal(formatTime12("12:00:00"), "12:00 PM"); assert.equal(formatTime12("13:30:00"), "1:30 PM");
});
test("formatDateLong does not shift the day", () => {
  assert.equal(formatDateLong("2026-11-27"), "Friday, November 27, 2026");
  assert.deepEqual(dayAndMonth("2026-11-09"), { day: "09", month: "NOV" });
});
test("addBusinessDays skips weekends", () => {
  // Fri 2026-11-27 (Manila) + 1 business day = Mon 2026-11-30
  assert.equal(addBusinessDays("2026-11-27T03:00:00Z", 1), "2026-11-30");
  assert.equal(addBusinessDays("2026-11-27T03:00:00Z", 3), "2026-12-02");
});
test("bookingRange", () => {
  const r = bookingRange(30, new Date("2026-11-27T03:00:00Z"));
  assert.equal(r.min, "2026-11-27"); assert.equal(r.max, "2026-12-27");
});
test("isOfficeOpen: hours, lunch break, weekend and closure", () => {
  const mon10 = new Date("2026-11-30T02:00:00Z");      // Mon 10:00 Manila
  const mon1230 = new Date("2026-11-30T04:30:00Z");    // Mon 12:30 Manila (break)
  const mon18 = new Date("2026-11-30T10:00:00Z");      // Mon 18:00 Manila
  const sat10 = new Date("2026-11-28T02:00:00Z");
  assert.equal(isOfficeOpen(weekdays, [], mon10), true);
  assert.equal(isOfficeOpen(weekdays, [], mon1230), false);
  assert.equal(isOfficeOpen(weekdays, [], mon18), false);
  assert.equal(isOfficeOpen(weekdays, [], sat10), false);
  assert.equal(isOfficeOpen(weekdays, [{ closure_date: "2026-11-30", reason: "Holiday" }], mon10), false);
});
test("closedReason", () => {
  assert.equal(closedReason("2026-11-30", weekdays, []), "");
  assert.match(closedReason("2026-11-29", weekdays, []), /closed on that day/);
  assert.match(closedReason("2026-11-30", weekdays, [{ closure_date: "2026-11-30", reason: "Holiday" }]), /Holiday/);
});
test("describeOfficeHours groups days and finds the break", () => {
  assert.deepEqual(describeOfficeHours(weekdays), { hoursText: "Mon – Fri, 8:00 AM – 5:00 PM", breakText: "12:00 PM – 1:00 PM" });
  const withSat = weekdays.map(r => r.weekday === 6 ? { ...r, is_open: true, close_time: "12:00:00", break_start: null, break_end: null } : r);
  assert.equal(describeOfficeHours(withSat).hoursText, "Mon – Fri, 8:00 AM – 5:00 PM; Sat, 8:00 AM – 12:00 PM");
  assert.equal(describeOfficeHours(weekdays.map(r => ({ ...r, is_open: false }))).hoursText, "Closed");
});

test("detectType reads real signatures", () => {
  assert.equal(detectType([0xFF, 0xD8, 0xFF, 0xE0]), "image/jpeg");
  assert.equal(detectType([0x89, 0x50, 0x4E, 0x47, 0x0D]), "image/png");
  assert.equal(detectType([0x25, 0x50, 0x44, 0x46, 0x2D]), "application/pdf");
  assert.equal(detectType([0x4D, 0x5A, 0x90, 0x00]), null);      // Windows .exe
  assert.equal(detectType([0x3C, 0x73, 0x76, 0x67]), null);      // <svg
});
test("safeFileName", () => {
  assert.equal(safeFileName("My Photo (1).JPG"), "my-photo-1-.jpg");
  assert.equal(safeFileName("../../etc/passwd"), "etc-passwd");
  assert.equal(safeFileName("résumé.pdf"), "r-sum-.pdf");
  assert.ok(safeFileName("a".repeat(300) + ".png").length <= 70);
});
test("checkFile rejects empty, oversized and renamed files", async () => {
  await assert.rejects(() => checkFile(new File([], "a.png")), /empty/);
  await assert.rejects(() => checkFile(new File([new Uint8Array(MAX_BYTES + 1)], "big.pdf")), /5 MB/);
  await assert.rejects(() => checkFile(new File([new Uint8Array([0x4D, 0x5A, 0x90, 0, 0, 0, 0, 0])], "virus.png", { type: "image/png" })), /JPG, PNG or PDF/);
  const good = await checkFile(new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0, 0, 0])], "doc.pdf"));
  assert.equal(good.mime, "application/pdf");
});

// ---------- CSV and printing ----------
import { toCsv } from "../BarangayFlow/js/csv.js";
import { fillTemplate, canPrint } from "../BarangayFlow/js/print.js";

test("csv: quotes commas and newlines, and defuses spreadsheet formulas", () => {
  const cols = [{ label: "Name", value: r => r.n }, { label: "Note", value: r => r.t }];
  const out = toCsv(cols, [{ n: "Santos, Maria", t: 'said "hi"\nbye' }, { n: "=HYPERLINK(\"http://evil\")", t: "+1" }, { n: "@sum", t: "-2" }, { n: null, t: undefined }]);
  const lines = out.split("\r\n");
  assert.equal(lines[0], "Name,Note");
  assert.equal(lines[1], '"Santos, Maria","said ""hi""\nbye"');
  assert.ok(lines[2].startsWith(`"'=HYPERLINK(`), "formula must be defused: " + lines[2]);
  assert.equal(lines[3], "'@sum,'-2");
  assert.equal(lines[4], ",");
});
test("fillTemplate replaces known placeholders and leaves unknown ones visible", () => {
  const t = "Certify {{full_name}} of {{ address }} for {{purpose}}. {{typo_here}}";
  assert.equal(fillTemplate(t, { full_name: "Maria", address: "12 Mabini", purpose: "Job" }), "Certify Maria of 12 Mabini for Job. {{typo_here}}");
  assert.equal(fillTemplate(null, {}), "");
});
test("only approved or released requests may be printed", () => {
  assert.equal(canPrint("approved"), true); assert.equal(canPrint("released"), true);
  for (const s of ["submitted", "under_review", "rejected", "cancelled"]) assert.equal(canPrint(s), false);
});

// ---------- Money ----------
import { summarize, toCents, formatMoney, looksLikeCardNumber } from "../BarangayFlow/js/finance.js";
import { manilaDayRange } from "../BarangayFlow/js/schedule.js";

test("money is added in centavos, so 0.1 + 0.2 is exactly 0.30", () => {
  assert.equal(toCents(0.1) + toCents(0.2), 30);
  assert.equal(toCents("50.00"), 5000); assert.equal(toCents(19.99), 1999);
  assert.equal(formatMoney(123456), "₱1,234.56"); assert.equal(formatMoney(0), "₱0.00");
});
test("summarize: voided payments are excluded from totals, grouped by method, service and Philippine day", () => {
  const rows = [
    { amount: 50, method: "cash", status: "recorded", paid_at: "2026-11-27T02:00:00Z", service_name: "Barangay Clearance" },   // Nov 27 10:00 Manila
    { amount: 0.1, method: "gcash_manual", status: "recorded", paid_at: "2026-11-27T17:00:00Z", service_name: null },          // Nov 28 01:00 Manila
    { amount: 0.2, method: "gcash_manual", status: "recorded", paid_at: "2026-11-28T03:00:00Z", service_name: null },
    { amount: 999, method: "cash", status: "voided", paid_at: "2026-11-28T03:00:00Z", service_name: "Barangay Clearance" }
  ];
  const s = summarize(rows);
  assert.equal(s.recordedCents, 5030); assert.equal(s.recordedCount, 3);
  assert.equal(s.voidedCents, 99900); assert.equal(s.voidedCount, 1);
  assert.deepEqual(s.byMethod.cash, { count: 1, cents: 5000 }); assert.deepEqual(s.byMethod.gcash_manual, { count: 2, cents: 30 });
  assert.deepEqual(s.byService["Other payments"], { count: 2, cents: 30 });
  assert.deepEqual(Object.keys(s.byDay).sort(), ["2026-11-27", "2026-11-28"]);
  assert.deepEqual(s.byDay["2026-11-28"], { count: 2, cents: 30 });
});
test("card numbers are refused in free text, but ordinary references are fine", () => {
  assert.equal(looksLikeCardNumber("4111 1111 1111 1111"), true);    // test Visa
  assert.equal(looksLikeCardNumber("5555-5555-5555-4444"), true);    // test Mastercard
  assert.equal(looksLikeCardNumber("378282246310005"), true);        // test Amex (15 digits)
  assert.equal(looksLikeCardNumber("1234 567 890 123"), false);      // 13-digit GCash-style reference
  assert.equal(looksLikeCardNumber("REF-2026-00045"), false);
  assert.equal(looksLikeCardNumber("4111 1111 1111 1112"), false);  // fails the Luhn check
  assert.equal(looksLikeCardNumber(""), false);
});
test("manilaDayRange covers whole Philippine days", () => {
  const r = manilaDayRange("2026-11-01", "2026-11-30");
  assert.equal(r.fromIso, "2026-10-31T16:00:00.000Z"); assert.equal(r.toIso, "2026-11-30T16:00:00.000Z");
});

// ---------- Reports and charts ----------
import { monthsBetween, monthLabel, mergeMonthly, percent, relabel, describeFilters, exportRows } from "../BarangayFlow/js/reports.js";
import { barPercents, columnHeights } from "../BarangayFlow/js/charts.js";

test("monthsBetween lists every month touched, across a year change", () => {
  assert.deepEqual(monthsBetween("2026-11-15", "2027-02-03"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.deepEqual(monthsBetween("2026-11-01", "2026-11-30"), ["2026-11"]);
  assert.equal(monthLabel("2026-03"), "Mar 2026");
});
test("mergeMonthly fills months with no activity with zero and reads the right field", () => {
  const rows = mergeMonthly(["2026-09", "2026-10", "2026-11"],
    { submitted: [{ month: "2026-09", count: 4 }, { month: "2026-11", count: 2 }], collected: [{ month: "2026-10", count: 3, total: 150.5 }] },
    { collected: "total" });
  assert.deepEqual(rows, [{ month: "2026-09", submitted: 4, collected: 0 }, { month: "2026-10", submitted: 0, collected: 150.5 }, { month: "2026-11", submitted: 2, collected: 0 }]);
});
test("percent, relabel, filters and export rows", () => {
  assert.equal(percent(1, 3), "33%"); assert.equal(percent(2, 3), "67%"); assert.equal(percent(0, 0), "—");
  assert.deepEqual(relabel([{ label: "male", count: 2 }, { label: "other", count: 1 }], { male: "Male" }), [{ label: "Male", count: 2 }, { label: "other", count: 1 }]);
  assert.equal(describeFilters({}), "None");
  assert.equal(describeFilters({ documentTypeName: "Barangay Clearance", purok: "Purok 2" }), "Document: Barangay Clearance; Purok: Purok 2");
  assert.deepEqual(exportRows("Payments", [{ label: "Cash", count: 2, total: 50.1 }, { label: "Walk-ins", count: 3 }]),
    [{ report: "Payments", group: "Cash", count: 2, amount: "50.10" }, { report: "Payments", group: "Walk-ins", count: 3, amount: "" }]);
});
test("chart scaling: the largest value always fills the chart, zero stays zero", () => {
  assert.deepEqual(barPercents([10, 5, 0]), [100, 50, 0]);
  assert.deepEqual(barPercents([0, 0]), [0, 0]);
  assert.deepEqual(barPercents([]), []);
  assert.deepEqual(columnHeights([8, 4, 0], 100), [100, 50, 0]);
  assert.deepEqual(columnHeights([0, 0], 100), [0, 0]);
});
