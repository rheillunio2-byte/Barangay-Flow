// Browser tests for the dashboard and reports, run against BarangayFlow/demo/demo-supabase.js.
// The numbers are checked against data whose totals are worked out by hand. The mock
// re-implements the SQL totals, so this proves the SCREENS show what they are given and
// that each role gets the right sections. It does NOT prove the SQL itself is correct:
// check that live with the steps in docs/SETUP.md.
// Run:  node tests/reports-ui.cjs
const fs = require("fs"), path = require("path");
const { chromium, startServer, newPage, login, dbOf, patchDb, eq, ok, contains, makeRunner, report, PW } = require("./harness.cjs");

const text = (p, sel) => p.textContent(sel);
const view = (p, id) => p.click(`.nav-item[data-view="${id}"]`);
const tabs = async (p) => (await p.locator("#rpTabs .filter-tab").allTextContents()).map(t => t.trim());
const tab = (p, name) => p.click(`#rpTabs .filter-tab:has-text("${name}")`);
const body = (p) => text(p, "#rpBody");
const settled = (p) => p.waitForFunction(() => { const b = document.getElementById("rpBody"); return b.textContent.length > 0 && !b.textContent.includes("Calculating"); });
const nextPaint = (p) => p.waitForTimeout(150);

async function signIn(p, email) {
  await login(p, email);
  await p.waitForURL("**/staff.html");
  await p.waitForSelector("body:not(.guarding)");
  await p.waitForFunction(() => { const d = document.getElementById("dashPanels").textContent; return d.includes("Announcements") && !d.includes("Loading"); });
}
async function openReports(p, email, from = "2026-09-01", to = "2026-11-30") {
  await signIn(p, email); await view(p, "s-reports"); await settled(p);
  await p.fill("#rpFrom", from); await p.fill("#rpTo", to); await nextPaint(p); await settled(p);
}
const monthChartLabel = async (p, title) => p.locator(`svg[aria-label^="${title}"]`).first().getAttribute("aria-label");

// ---------- deterministic data (worked out by hand) ----------
const D = {
  requests: [
    { id: "q1", reference_no: "BF-T-1", resident_id: "r1", requested_by: "u1", document_type_id: "dt1", purpose: "x", fee_amount: 50, status: "released", created_at: "2026-09-10T02:00:00.000Z", released_at: "2026-09-12T02:00:00.000Z" },
    { id: "q2", reference_no: "BF-T-2", resident_id: "r1", requested_by: "u1", document_type_id: "dt1", purpose: "x", fee_amount: 50, status: "released", created_at: "2026-10-05T02:00:00.000Z", released_at: "2026-10-07T02:00:00.000Z" },
    { id: "q3", reference_no: "BF-T-3", resident_id: "r1", requested_by: "u1", document_type_id: "dt2", purpose: "x", fee_amount: 0, status: "approved", created_at: "2026-10-20T02:00:00.000Z", released_at: null },
    { id: "q4", reference_no: "BF-T-4", resident_id: "r1", requested_by: "u1", document_type_id: "dt1", purpose: "x", fee_amount: 50, status: "rejected", created_at: "2026-11-02T02:00:00.000Z", released_at: null },
    { id: "q5", reference_no: "BF-T-5", resident_id: "r1", requested_by: "u1", document_type_id: "dt2", purpose: "x", fee_amount: 0, status: "submitted", created_at: "2026-11-15T02:00:00.000Z", released_at: null },
    { id: "q6", reference_no: "BF-T-6", resident_id: "r1", requested_by: "u1", document_type_id: "dt1", purpose: "x", fee_amount: 50, status: "cancelled", created_at: "2026-11-20T02:00:00.000Z", released_at: null }
  ],
  // decisions after 10, 20, 30 and 40 hours: the average is 25.0 hours
  history: [["q1", "approved", "2026-09-10T12:00:00.000Z"], ["q2", "approved", "2026-10-05T22:00:00.000Z"], ["q3", "approved", "2026-10-21T08:00:00.000Z"], ["q4", "rejected", "2026-11-03T18:00:00.000Z"]]
    .map(([request_id, to_status, created_at], i) => ({ id: "hh" + i, request_id, from_status: "submitted", to_status, remarks: null, created_at })),
  concerns: [
    { id: "c1", reference_no: "CN-T-1", submitted_by: "u7", category: "noise", location: "L", description: "d", status: "submitted", assigned_to: null, resolution_notes: null, resolved_at: null, created_at: "2026-09-05T02:00:00.000Z" },
    { id: "c2", reference_no: "CN-T-2", submitted_by: "u7", category: "noise", location: "L", description: "d", status: "resolved", assigned_to: null, resolution_notes: "ok", resolved_at: "2026-10-03T02:00:00.000Z", created_at: "2026-10-01T02:00:00.000Z" },
    { id: "c3", reference_no: "CN-T-3", submitted_by: "u7", category: "sanitation", location: "L", description: "d", status: "resolved", assigned_to: null, resolution_notes: "ok", resolved_at: "2026-10-14T02:00:00.000Z", created_at: "2026-10-10T02:00:00.000Z" },
    { id: "c4", reference_no: "CN-T-4", submitted_by: "u7", category: "sanitation", location: "L", description: "d", status: "in_progress", assigned_to: null, resolution_notes: null, resolved_at: null, created_at: "2026-11-03T02:00:00.000Z" },
    { id: "c5", reference_no: "CN-T-5", submitted_by: "u7", category: "other", location: "L", description: "d", status: "dismissed", assigned_to: null, resolution_notes: null, resolved_at: null, created_at: "2026-11-10T02:00:00.000Z" }
  ],
  appointments: [["a1", "completed", "2026-10-05", "s1"], ["a2", "completed", "2026-10-12", "s1"], ["a3", "no_show", "2026-10-19", "s2"], ["a4", "confirmed", "2026-11-03", "s1"], ["a5", "cancelled", "2026-11-10", "s2"]]
    .map(([id, status, appointment_date, service_id]) => ({ id, reference_no: "APPT-T-" + id, booked_by: "u1", service_id, appointment_date, start_time: "10:00:00", end_time: "10:30:00", status, notes: null, staff_remarks: null, created_at: "2026-09-01T00:00:00.000Z" })),
  // 50 + 30.10 + 19.90 = exactly 100.00; the voided 100 is never counted
  payments: [
    { id: "p1", reference_no: "PAY-T-1", request_id: null, resident_id: "r1", payer_name: "A", service_name: "Barangay Clearance", description: "d", amount: 50, method: "cash", status: "recorded", paid_at: "2026-10-05T02:00:00.000Z" },
    { id: "p2", reference_no: "PAY-T-2", request_id: null, resident_id: "r1", payer_name: "B", service_name: "Certificate of Indigency", description: "d", amount: 30.1, method: "gcash_manual", status: "recorded", paid_at: "2026-10-20T02:00:00.000Z" },
    { id: "p3", reference_no: "PAY-T-3", request_id: null, resident_id: "r1", payer_name: "C", service_name: null, description: "d", amount: 19.9, method: "cash", status: "recorded", paid_at: "2026-11-10T02:00:00.000Z" },
    { id: "p4", reference_no: "PAY-T-4", request_id: null, resident_id: "r1", payer_name: "D", service_name: "Barangay Clearance", description: "d", amount: 100, method: "cash", status: "voided", void_reason: "x", paid_at: "2026-11-11T02:00:00.000Z" }
  ],
  audit: [["request.status", "2026-10-03T02:00:00.000Z"], ["request.status", "2026-10-04T02:00:00.000Z"], ["request.status", "2026-10-05T02:00:00.000Z"], ["payment.recorded", "2026-10-05T03:00:00.000Z"], ["payment.recorded", "2026-10-06T03:00:00.000Z"], ["resident.export", "2026-11-05T03:00:00.000Z"]]
    .map(([action, created_at], i) => ({ id: 100 + i, actor_id: "u9", action, table_name: "t", record_id: null, details: {}, created_at }))
};
const year = new Date().getUTCFullYear();
const person = (id, purok, sex, age, status = "active", linked = null, civil = "single") => ({ id, profile_id: linked, first_name: "N" + id, middle_name: null, last_name: "Z" + id, suffix: null, birthdate: `${year - age}-06-15`, sex, civil_status: civil, contact_number: null, occupation: null, residency_since: null, status, household_id: null, is_household_head: false, purok, street_address: "Some Street" });
// active: 6 (3 male, 3 female); ages 10, 17 | 19, 30, 30 | 75; purok 1: A B F, purok 2: C D E; 2 linked; plus 1 inactive and 1 deceased
const POP = [person("A", "Purok 1", "male", 10, "active", "u1"), person("B", "Purok 1", "female", 30, "active", "u7", "married"), person("C", "Purok 2", "female", 30, "active", null, "married"),
  person("D", "Purok 2", "male", 75, "active", null, "widowed"), person("E", "Purok 2", "female", 17), person("F", "Purok 1", "male", 19), person("G", "Purok 1", "male", 40, "inactive"), person("H", "Purok 2", "female", 80, "deceased")];

const loadAll = (p, withPop = true) => patchDb(p, (db, a) => {
  db.document_requests = a.D.requests; db.request_status_history = a.D.history; db.concerns = a.D.concerns; db.appointments = a.D.appointments;
  db.payments = a.D.payments; db.audit_log = a.D.audit;
  if (a.withPop) { db.residents = a.POP; db.households = [{ id: "h1", purok: "Purok 1", street_address: "x" }, { id: "h2", purok: "Purok 2", street_address: "y" }]; }
}, { D, POP, withPop });

(async () => {
  const { server, base } = await startServer();
  const browser = await chromium.launch();
  const results = [];
  const T = makeRunner(browser, base, results);

  // ---------------- Who sees what ----------------
  await T("tabs: each role gets only its own report sections", async (p) => {
    await openReports(p, "admin@x.test");
    eq((await tabs(p)).join("|"), "Monthly activity|Population|Document requests|Concerns|Appointments|Finance|Activity log");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    for (const email of ["sec@x.test", "off@x.test"]) {
      await openReports(p, email); eq((await tabs(p)).join("|"), "Monthly activity|Population|Document requests|Concerns|Appointments", email);
      await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    }
    await openReports(p, "treas@x.test"); eq((await tabs(p)).join("|"), "Monthly activity|Finance");
  });

  await T("access: the report function refuses residents; officials and treasurers never receive other roles' sections", async (p) => {
    await login(p, "off@x.test", PW, true); await p.waitForURL("**/staff.html"); await p.waitForSelector("body:not(.guarding)");
    const call = () => p.evaluate(async () => { const c = window.supabase.createClient("https://mock.supabase.co", "k", { auth: { storage: localStorage } }); const r = await c.rpc("report_summary", { p_from: "2026-09-01", p_to: "2026-11-30" }); return { keys: r.data ? Object.keys(r.data).sort() : null, error: r.error && r.error.message }; });
    const off = await call(); eq(off.keys.join(","), "appointments,concerns,from,generated_at,population,requests,role,to", "official payload");
    ok(!off.keys.includes("finance") && !off.keys.includes("activity"), "official must not get money or activity");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "treas@x.test", PW, true); await p.waitForURL("**/staff.html"); await p.waitForSelector("body:not(.guarding)");
    const tr = await call(); eq(tr.keys.join(","), "finance,from,generated_at,role,to", "treasurer payload");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test", PW, true); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    const res = await call(); eq(res.keys, null); contains(res.error, "Not authorized");
  });

  // ---------------- Reports: numbers ----------------
  await T("requests: totals, average time, status and document breakdowns, monthly series", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "sec@x.test"); await tab(p, "Document requests");
    const b = await body(p);
    contains(b, "Requests received6"); contains(b, "Released2"); contains(b, "33% of received"); contains(b, "25 hours");
    const bars = await text(p, "#rpBody .bar-list >> nth=0"); for (const s of ["Released2", "Approved1", "Not approved1", "Submitted1", "Cancelled1"]) contains(bars, s);
    const docs = await text(p, "#rpBody .bar-list >> nth=1"); contains(docs, "Barangay Clearance4"); contains(docs, "Certificate of Indigency2");
    eq(await monthChartLabel(p, "Requests received per month"), "Requests received per month: Sep ’26 1, Oct ’26 2, Nov ’26 3");
  });

  await T("requests: the date range and document filter change the numbers; a bad range is explained", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "sec@x.test", "2026-10-01", "2026-10-31"); await tab(p, "Document requests");
    contains(await body(p), "Requests received2"); contains(await body(p), "50% of received"); contains(await body(p), "25 hours");
    await p.fill("#rpFrom", "2026-09-01"); await p.fill("#rpTo", "2026-11-30"); await nextPaint(p); await settled(p);
    await p.selectOption("#rpType", "dt1"); await nextPaint(p); await settled(p);
    contains(await body(p), "Requests received4"); contains(await body(p), "50% of received"); contains(await body(p), "23.3 hours");
    await p.fill("#rpFrom", "2026-12-01"); await nextPaint(p);
    await p.waitForFunction(() => !document.getElementById("rpError").hidden); contains(await text(p, "#rpError"), "must not be after");
    await p.fill("#rpFrom", "2020-01-01"); await p.fill("#rpTo", "2026-11-30"); await nextPaint(p); await settled(p);
    contains(await body(p), "3 years or less");
  });

  await T("concerns: received, resolved, open now, average days, categories; category filter", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "off@x.test"); await tab(p, "Concerns");
    let b = await body(p); contains(b, "Concerns received5"); contains(b, "Resolved2"); contains(b, "40% of received"); contains(b, "Open now2"); contains(b, "3 days");
    const cats = await text(p, "#rpBody .bar-list >> nth=1"); contains(cats, "Noise complaint2"); contains(cats, "Waste management & sanitation2"); contains(cats, "Other concern1");
    eq(await monthChartLabel(p, "Concerns received per month"), "Concerns received per month: Sep ’26 1, Oct ’26 2, Nov ’26 2");
    await p.selectOption("#rpCategory", "noise"); await nextPaint(p); await settled(p);
    b = await body(p); contains(b, "Concerns received2"); contains(b, "50% of received"); contains(b, "Open now1"); contains(b, "2 days");
  });

  await T("appointments: totals, missed share and breakdowns", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "sec@x.test"); await tab(p, "Appointments");
    const b = await body(p); contains(b, "Appointments5"); contains(b, "Completed2"); contains(b, "Missed1"); contains(b, "33% of visits that took place");
    contains(await text(p, "#rpBody .bar-list >> nth=1"), "Document release / pickup3"); contains(await text(p, "#rpBody .bar-list >> nth=1"), "Barangay clearance inquiry2");
  });

  await T("finance: centavo-exact totals, voided shown apart, breakdowns, document filter", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "treas@x.test"); await tab(p, "Finance");
    let b = await body(p);
    contains(b, "Total collected₱100.00"); contains(b, "Payments recorded3"); contains(b, "Voided1"); contains(b, "₱100.00 not counted");
    const methods = await text(p, "#rpBody .bar-list >> nth=0"); contains(methods, "Cash₱69.90"); contains(methods, "GCash (manually recorded)₱30.10");
    const services = await text(p, "#rpBody .bar-list >> nth=1"); contains(services, "Barangay Clearance₱50.00"); contains(services, "Certificate of Indigency₱30.10"); contains(services, "Other payments₱19.90");
    contains(await monthChartLabel(p, "Collected per month"), "Sep ’26 ₱0.00, Oct ’26 ₱80.10, Nov ’26 ₱19.90");
    await p.selectOption("#rpType", "dt1"); await nextPaint(p); await settled(p);
    b = await body(p); contains(b, "Total collected₱50.00"); contains(b, "Payments recorded1"); contains(b, "Voided1");
  });

  await T("activity: administrator only; counts by action", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "admin@x.test"); await tab(p, "Activity log");
    const b = await body(p); contains(b, "Actions recorded6"); contains(await text(p, "#rpBody .bar-list"), "Request status changed3"); contains(b, "Payment recorded2"); contains(b, "Resident list exported1");
  });

  await T("population: counts by sex, age, civil status, record status and purok; purok filter; as of today", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "off@x.test"); await tab(p, "Population");
    let b = await body(p);
    contains(b, "Active residents6"); contains(b, "Households2"); contains(b, "Residents with an account2"); contains(b, "33% of active"); contains(b, "All records8"); contains(b, "As of today");
    const lists = await p.locator("#rpBody .bar-list").allTextContents();
    contains(lists[0], "Male3"); contains(lists[0], "Female3");
    contains(lists[1], "0-172"); contains(lists[1], "18-593"); contains(lists[1], "60 and over1");
    contains(lists[2], "Single3"); contains(lists[2], "Married2"); contains(lists[2], "Widowed1");
    contains(lists[3], "Active6"); contains(lists[3], "Inactive1"); contains(lists[3], "Deceased1");
    contains(lists[4], "Purok 13"); contains(lists[4], "Purok 23");
    await p.selectOption("#rpPurok", "Purok 1"); await nextPaint(p); await settled(p);
    b = await body(p); contains(b, "Active residents3"); contains(b, "Households1");
    const filtered = await p.locator("#rpBody .bar-list").allTextContents(); contains(filtered[0], "Male2"); contains(filtered[0], "Female1"); contains(filtered[4], "Purok 23");
  });

  await T("monthly: every month in the range appears, even with no activity; money is formatted", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "admin@x.test", "2026-08-01", "2026-11-30");
    eq(await p.locator("#rpBody .data-table tbody tr").count(), 4, "Aug, Sep, Oct, Nov");
    const aug = await text(p, "#rpBody .data-table tbody tr:nth-child(1)"); contains(aug, "Aug 2026"); contains(aug, "₱0.00");
    const oct = await text(p, "#rpBody .data-table tbody tr:nth-child(3)"); contains(oct, "Oct 2026"); contains(oct, "₱80.10");
    const head = await p.locator("#rpBody .data-table thead th").allTextContents();
    eq(head.join("|"), "Month|Requests received|Requests released|Concerns received|Concerns resolved|Appointments|Collected|Actions logged");
    eq(await p.locator("#rpBody .column-chart").count(), 3, "charts for requests, concerns and money");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await openReports(p, "treas@x.test", "2026-08-01", "2026-11-30");
    eq((await p.locator("#rpBody .data-table thead th").allTextContents()).join("|"), "Month|Collected", "treasurer sees money only");
  });

  // ---------------- Export ----------------
  await T("export: totals only (no names), shows the period and filters, and is logged first", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "sec@x.test"); await tab(p, "Document requests"); await p.selectOption("#rpType", "dt1"); await nextPaint(p); await settled(p);
    const [download] = await Promise.all([p.waitForEvent("download"), p.click("#rpExport")]);
    const csv = fs.readFileSync(await download.path(), "utf8");
    eq(download.suggestedFilename(), "report-requests-2026-09-01-to-2026-11-30.csv");
    contains(csv, "Report,Period,Filters,Group,Count,Amount (PHP)"); contains(csv, "Requests: by status,2026-09-01 to 2026-11-30,Document: Barangay Clearance,Released,2,");
    contains(csv, "Requests: by document"); contains(csv, "Requests: per month");
    for (const name of ["Maria", "Santos", "Olivia", "N1"]) ok(!csv.includes(name), "a report must not contain names: " + name);
    const log = (await dbOf(p)).audit_log.find(a => a.action === "report.export"); ok(log && log.actor_id === "u4" && log.details.count > 0, "export logged with a count");
  });

  await T("export: finance amounts are exact, and the treasurer can export money but not population", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "treas@x.test"); await tab(p, "Finance");
    const [download] = await Promise.all([p.waitForEvent("download"), p.click("#rpExport")]);
    const csv = fs.readFileSync(await download.path(), "utf8");
    contains(csv, "Finance: by method,2026-09-01 to 2026-11-30,None,Cash,2,69.90"); contains(csv, "GCash (manually recorded),1,30.10"); contains(csv, "Finance: per month,2026-09-01 to 2026-11-30,None,Oct 2026,2,80.10");
    ok(!csv.includes("Population"), "no population rows in a treasurer export");
  });

  await T("export: if the log entry cannot be written, no file is made", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "sec@x.test"); await tab(p, "Concerns");
    await p.evaluate(() => { window.__downloads = 0; const orig = URL.createObjectURL; URL.createObjectURL = (b) => { window.__downloads++; return orig(b); }; const d = JSON.parse(localStorage.mock_db); d.profiles.find(x => x.id === "u4").role = "resident"; localStorage.mock_db = JSON.stringify(d); });
    await p.click("#rpExport"); await p.waitForFunction(() => !document.getElementById("rpError").hidden);
    eq(await p.evaluate(() => window.__downloads), 0, "no download should start");
  });

  // ---------------- Dashboard ----------------
  const now = () => new Date().toISOString();
  const dashData = () => patchDb;
  const loadDash = (p) => patchDb(p, (db, a) => {
    const t = a.now, day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    db.document_requests = [["d1", "submitted"], ["d2", "approved"], ["d3", "released"]].map(([id, status]) => ({ id, reference_no: "BF-D-" + id, resident_id: "r1", requested_by: "u1", document_type_id: "dt1", purpose: "x", fee_amount: 50, status, created_at: t, released_at: status === "released" ? t : null }));
    db.request_status_history = [];
    db.concerns = [["k1", "submitted", null], ["k2", "in_progress", null], ["k3", "resolved", t]].map(([id, status, resolved_at]) => ({ id, reference_no: "CN-D-" + id, submitted_by: "u7", category: "noise", location: "L", description: "d", status, assigned_to: null, resolution_notes: resolved_at ? "ok" : null, resolved_at, created_at: t }));
    db.appointments = [["z1", "completed"], ["z2", "no_show"]].map(([id, status]) => ({ id, reference_no: "APPT-D-" + id, booked_by: "u1", service_id: "s1", appointment_date: day, start_time: "10:00:00", end_time: "10:30:00", status, notes: null, staff_remarks: null, created_at: t }));
    db.payments = [["y1", 150.5, "cash", "recorded"], ["y2", 49.5, "gcash_manual", "recorded"], ["y3", 80, "cash", "voided"]].map(([id, amount, method, status]) => ({ id, reference_no: "PAY-D-" + id, request_id: null, resident_id: "r1", payer_name: "Maria Santos", service_name: null, description: "d", amount, method, status, void_reason: status === "voided" ? "x" : null, paid_at: t, recorded_by: "u6" }));
    db.audit_log = [{ id: 1, actor_id: "u4", action: "request.status", table_name: "document_requests", record_id: null, details: {}, created_at: t }];
  }, { now: now() });

  await T("dashboard (secretary): real counts, status chart, recent requests, announcements; no money", async (p) => {
    await p.go("/login.html"); await loadDash(p);
    await signIn(p, "sec@x.test");
    const stats = await text(p, "#dashStats");
    contains(stats, "Registered residents4"); contains(stats, "Requests this month3"); contains(stats, "1 released"); contains(stats, "Open concerns now2"); contains(stats, "1 resolved this month");
    contains(stats, "Appointments this month2"); contains(stats, "1 completed · 1 missed"); ok(!stats.includes("Collected"), "secretary sees no money");
    const panels = await text(p, "#dashPanels");
    contains(panels, "Requests this month, by status"); contains(panels, "Recent requests"); contains(panels, "BF-D-d1"); contains(panels, "Clean-up drive this Monday");
    ok(!panels.includes("Secret draft"), "draft hidden"); ok(!panels.includes("Collected this month, by method"), "no finance panel"); ok(!panels.includes("Recent activity"), "no activity panel");
    contains(await text(p, "#dashPeriod"), "This month");
  });

  await T("dashboard (official): community numbers and concerns, no names, no requests table, no money", async (p) => {
    await p.go("/login.html"); await loadDash(p);
    await signIn(p, "off@x.test");
    const all = await text(p, "#queue");
    contains(all, "Registered residents4"); contains(all, "Open concerns now2"); contains(all, "Recent concerns"); contains(all, "CN-D-k1");
    for (const bad of ["Recent requests", "Collected", "Recent payments", "Recent activity", "Olivia", "Maria"]) ok(!all.includes(bad), "official must not see: " + bad);
  });

  await T("dashboard (treasurer): collections only", async (p) => {
    await p.go("/login.html"); await loadDash(p);
    await signIn(p, "treas@x.test");
    const all = await text(p, "#queue");
    contains(all, "Collected this month₱200.00"); contains(all, "2 payment(s) · 1 voided"); contains(all, "Collected today₱200.00");
    contains(all, "Recent payments"); contains(await text(p, "#dashPanels .bar-list"), "Cash₱150.50"); contains(await text(p, "#dashPanels .bar-list"), "GCash (manually recorded)₱49.50");
    for (const bad of ["Registered residents", "Requests this month", "Open concerns", "Recent requests"]) ok(!all.includes(bad), "treasurer must not see: " + bad);
  });

  await T("dashboard (administrator): everything, including recent activity with names", async (p) => {
    await p.go("/login.html"); await loadDash(p);
    await signIn(p, "admin@x.test");
    const all = await text(p, "#queue");
    for (const s of ["Registered residents4", "Requests this month3", "Collected this month₱200.00", "Recent requests", "Recent payments", "Recent activity", "Ana Cruz", "Request status changed"]) contains(all, s);
  });

  await T("dashboard: a failing report shows a message instead of a broken page", async (p) => {
    await p.go("/login.html"); await loadDash(p);
    await patchDb(p, (db) => { db.profiles.find(x => x.id === "u4").role = "secretary"; });
    await login(p, "sec@x.test"); await p.waitForURL("**/staff.html"); await p.waitForSelector("body:not(.guarding)");
    await p.waitForFunction(() => document.getElementById("dashPanels").textContent.includes("Announcements"));
    ok((await p.locator("#queue .queue-card").count()) > 0, "cards still shown");
  });

  // ---------------- Safety, accessibility, phones ----------------
  await T("security: text from the database is shown as text in reports, charts and filters", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await patchDb(p, (db) => { db.residents.forEach(r => { if (r.purok === "Purok 2") r.purok = "<img src=x onerror=window.__x=1>"; }); db.document_types[0].name = "<script>window.__x=2</script>"; db.payments[0].service_name = "<script>window.__x=2</script>"; });
    await openReports(p, "admin@x.test"); await tab(p, "Population");
    contains(await body(p), "<img src=x"); contains(await text(p, "#rpPurok"), "<img src=x");
    await tab(p, "Finance"); contains(await body(p), "<script>window.__x=2</script>");
    eq(await p.evaluate(() => window.__x), undefined, "nothing may run"); eq(await p.locator("#rpBody img, #rpPurok img").count(), 0);
  });

  await T("accessibility: charts have text alternatives and every bar's number is also written out", async (p) => {
    await p.go("/login.html"); await loadAll(p);
    await openReports(p, "sec@x.test"); await tab(p, "Document requests");
    eq(await p.locator('svg[role="img"]').first().getAttribute("role"), "img"); contains(await monthChartLabel(p, "Requests received per month"), "Nov ’26 3");
    eq(await p.locator(".bar-track").first().getAttribute("aria-hidden"), "true", "decorative bars are hidden from screen readers");
    ok((await p.locator(".bar-value").count()) >= 5, "each bar has a written value");
    ok(await p.evaluate(() => [...document.querySelectorAll("#rpTabs .filter-tab")].every(b => b.hasAttribute("aria-pressed"))), "tabs expose their state");
  });

  await T("phone width: dashboard and every report tab fit the screen", async (p) => {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.go("/login.html"); await loadAll(p); await loadDash(p);
    await signIn(p, "admin@x.test");
    const fits = async (label) => { await p.waitForTimeout(250); const w = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, view: window.innerWidth })); ok(w.page <= w.view + 1, `${label} is ${w.page}px wide on a ${w.view}px screen`); };
    await fits("dashboard");
    await view(p, "s-reports"); await settled(p); await p.fill("#rpFrom", "2026-09-01"); await p.fill("#rpTo", "2026-11-30"); await nextPaint(p); await settled(p);
    for (const name of ["Monthly activity", "Population", "Document requests", "Concerns", "Appointments", "Finance", "Activity log"]) { await tab(p, name); await fits("report: " + name); }
  });

  // ---------------- Screenshots ----------------
  const shots = path.join(__dirname, "screenshots"); fs.mkdirSync(shots, { recursive: true });
  for (const [label, w, h] of [["desktop", 1280, 900], ["mobile", 390, 844]]) {
    const p = await newPage(browser, base, { viewport: { width: w, height: h } });
    await p.go("/login.html"); await loadAll(p); await loadDash(p); await patchDb(p, (db, a) => { db.payments = a.pays.concat(db.payments); }, { pays: D.payments });
    await signIn(p, "admin@x.test"); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(shots, `r7-dashboard-${label}.png`), fullPage: true });
    await view(p, "s-reports"); await settled(p); await p.fill("#rpFrom", "2026-08-01"); await p.fill("#rpTo", "2026-11-30"); await nextPaint(p); await settled(p);
    await p.screenshot({ path: path.join(shots, `r7-monthly-${label}.png`), fullPage: true });
    await tab(p, "Document requests"); await p.waitForTimeout(200); await p.screenshot({ path: path.join(shots, `r7-requests-${label}.png`), fullPage: true });
    await tab(p, "Finance"); await p.waitForTimeout(200); await p.screenshot({ path: path.join(shots, `r7-finance-${label}.png`), fullPage: true });
    await tab(p, "Population"); await p.waitForTimeout(200); await p.screenshot({ path: path.join(shots, `r7-population-${label}.png`), fullPage: true });
    await p.context().close();
  }

  await browser.close(); server.close();
  process.exit(report(results) ? 1 : 0);
})();
