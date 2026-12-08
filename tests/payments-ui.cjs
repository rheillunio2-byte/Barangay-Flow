// Browser tests for payments and the treasurer's tools, run against BarangayFlow/demo/demo-supabase.js.
// They prove the PAGE logic (what is sent, shown and refused). They do NOT prove the real
// database rules (fee coverage, unique OR numbers, void-only) which must be tested live.
// Run:  node tests/payments-ui.cjs
const fs = require("fs"), path = require("path");
const { chromium, startServer, newPage, login, dbOf, patchDb, eq, ok, contains, makeRunner, report } = require("./harness.cjs");

const text = (p, sel) => p.textContent(sel);
const view = (p, id) => p.click(`.nav-item[data-view="${id}"]`);
const toastText = (p) => p.textContent("#toastMessage");
const row = (p, needle) => p.locator(".data-table tbody tr", { hasText: needle });
const modalOpen = (p) => p.waitForSelector("#modal.show");
const modalGone = (p) => p.waitForFunction(() => !document.getElementById("modal").classList.contains("show"));
const manilaToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const waitTable = (p, id) => p.waitForSelector(`#${id} .data-table tbody tr, #${id} .empty-state:not(:has-text("Loading"))`);

async function signIn(p, email = "treas@x.test") {
  await login(p, email);
  await p.waitForURL("**/staff.html");
  await p.waitForSelector("body:not(.guarding)");
  await p.waitForSelector("#queueCards > *, #queueNote:not([hidden])");
}
async function openPayments(p, email) { await signIn(p, email); await view(p, "s-payments"); await p.waitForSelector("#payCards > *"); await waitTable(p, "payList"); }
const pay = (id, extra = {}) => ({ id, reference_no: "PAY-2026-" + id, request_id: null, resident_id: "r1", payer_name: "Maria Santos", service_name: null, description: "Cedula", amount: 100, method: "cash", transaction_ref: null, or_number: null, status: "recorded", paid_at: new Date().toISOString(), recorded_by: "u6", void_reason: null, voided_at: null, ...extra });

(async () => {
  const { server, base } = await startServer();
  const browser = await chromium.launch();
  const results = [];
  const T = makeRunner(browser, base, results);

  // ---------------- Access ----------------
  await T("access: payments are for treasurer and administrator only; secretary and official never see them", async (p) => {
    await openPayments(p, "treas@x.test");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signIn(p, "admin@x.test"); ok((await p.locator("#staffNav .nav-item span").allTextContents()).includes("Payments"), "admin sees Payments");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    for (const email of ["sec@x.test", "off@x.test"]) {
      await signIn(p, email);
      const items = await p.locator("#staffNav .nav-item span").allTextContents();
      ok(!items.includes("Payments") && !items.includes("Document fees"), email + " must not see money screens");
      ok(!(await text(p, "#queueCards")).includes("Collected today"), email + " must not see collections");
      await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    }
  });

  await T("queue: the treasurer sees today's collection", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db, a) => { db.payments.push(a.a, a.b, a.c); }, { a: pay("1", { amount: 150.5 }), b: pay("2", { amount: 49.5, method: "gcash_manual" }), c: pay("3", { amount: 999, status: "voided", void_reason: "Wrong", voided_at: new Date().toISOString() }) });
    await signIn(p);
    const card = p.locator("#queueCards .queue-card", { hasText: "Collected today" });
    eq((await card.locator("b").textContent()), "₱200.00"); contains(await card.textContent(), "2 payment(s)");
    await card.click(); await p.waitForSelector("#s-payments.active");
  });

  // ---------------- Record ----------------
  await T("record: a request payment is looked up, prefilled, saved, and offered for printing", async (p) => {
    await openPayments(p);
    await p.click("#payRecord"); await modalOpen(p);
    await p.click("#modalBody button:has-text('Find request')"); contains(await text(p, "#modalBody .form-error"), "reference number");
    await p.fill("#pr-ref", "BF-9999-0000"); await p.click("#modalBody button:has-text('Find request')");
    await p.waitForSelector("#pr-found .empty-state"); contains(await text(p, "#pr-found"), "No request was found");
    await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "Find the request first");
    await p.fill("#pr-ref", "bf-2026-0001"); await p.click("#modalBody button:has-text('Find request')");
    await p.waitForSelector("#pr-found .found-card");
    contains(await text(p, "#pr-found"), "Barangay Clearance"); contains(await text(p, "#pr-found"), "From: Maria Santos"); contains(await text(p, "#pr-found"), "₱50.00");
    eq(await p.inputValue("#pr-amount"), "50.00"); contains(await p.inputValue("#pr-desc"), "BF-2026-0001");
    await p.fill("#pr-or", "0012345"); await p.fill("#pr-tx", "GC-884412");
    await p.click("#modalBody button[type=submit]"); await p.waitForSelector("#modalTitle:has-text('Payment recorded')");
    contains(await toastText(p), "PAY-2026-0001"); contains(await toastText(p), "official receipt");
    contains(await text(p, "#modalBody"), "not an official receipt");
    const db = await dbOf(p); const pm = db.payments[0];
    eq(pm.request_id, "req0"); eq(pm.resident_id, "r1"); eq(pm.payer_name, "Maria Santos"); eq(pm.service_name, "Barangay Clearance"); eq(pm.amount, 50);
    eq(pm.status, "recorded"); eq(pm.recorded_by, "u6"); eq(pm.or_number, "0012345"); eq(pm.transaction_ref, "GC-884412");
    ok(db.audit_log.some(a => a.action === "payment.recorded"), "logged");
    await p.click("#modalBody button:has-text('Done')"); await modalGone(p);
    await p.waitForSelector("#payList tbody tr:has-text('PAY-2026-0001')"); contains(await text(p, "#payCards"), "₱50.00");
  });

  await T("record: already-paid and closed requests are refused; a request cannot be paid twice", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db) => { db.payments.push({ id: "px", reference_no: "PAY-2026-0050", request_id: "req0", resident_id: "r1", payer_name: "Maria Santos", amount: 50, method: "cash", status: "recorded", paid_at: new Date().toISOString(), recorded_by: "u6" });
      db.document_requests.find(r => r.id === "reqO").status = "cancelled"; });
    await openPayments(p); await p.click("#payRecord"); await modalOpen(p);
    await p.fill("#pr-ref", "BF-2026-0001"); await p.click("#modalBody button:has-text('Find request')");
    await p.waitForSelector("#pr-found .found-card"); contains(await text(p, "#pr-found"), "already has a recorded payment");
    await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "Find the request first");
    await p.fill("#pr-ref", "BF-2026-0900"); await p.click("#modalBody button:has-text('Find request')");
    await p.waitForFunction(() => document.getElementById("pr-found").textContent.includes("cancelled"));
    eq((await dbOf(p)).payments.length, 1);
  });

  await T("record: amount, description and card-number checks; underpaying a fee is refused", async (p) => {
    await openPayments(p); await p.click("#payRecord"); await modalOpen(p);
    await p.fill("#pr-ref", "BF-2026-0001"); await p.click("#modalBody button:has-text('Find request')"); await p.waitForSelector("#pr-found .found-card");
    const submit = () => p.click("#modalBody button[type=submit]");
    await p.fill("#pr-amount", "20"); await submit(); contains(await text(p, "#modalBody .form-error"), "must cover the fee of ₱50.00");
    await p.fill("#pr-amount", "50.555"); await submit(); contains(await text(p, "#modalBody .form-error"), "Enter the amount");
    await p.fill("#pr-amount", "-5"); await submit(); contains(await text(p, "#modalBody .form-error"), "Enter the amount");
    await p.fill("#pr-amount", "50"); await p.fill("#pr-desc", "ab"); await submit(); contains(await text(p, "#modalBody .form-error"), "description");
    await p.fill("#pr-desc", "Barangay Clearance fee"); await p.fill("#pr-tx", "4111 1111 1111 1111"); await submit();
    contains(await text(p, "#modalBody .form-error"), "payment card number");
    await p.fill("#pr-tx", ""); await p.fill("#pr-or", "5555-5555-5555-4444"); await submit(); contains(await text(p, "#modalBody .form-error"), "payment card number");
    eq((await dbOf(p)).payments.length, 0, "nothing was sent");
    await p.fill("#pr-or", ""); await p.fill("#pr-tx", "1234 567 890 123"); await p.fill("#pr-amount", "75"); await submit();   // a 13-digit GCash reference is fine; overpaying is allowed
    await p.waitForSelector("#modalTitle:has-text('Payment recorded')");
    eq((await dbOf(p)).payments[0].amount, 75);
  });

  await T("record: duplicate official receipt numbers are refused, even for voided records", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db, a) => { db.payments.push(a); }, pay("7", { or_number: "OR-777", status: "voided", void_reason: "Typo", voided_at: new Date().toISOString() }));
    await openPayments(p); await p.click("#payRecord"); await modalOpen(p);
    await p.selectOption("#pr-mode", "other"); await p.fill("#pr-name", "olivia"); await p.click("#modalBody button:has-text('Search')");
    await p.waitForSelector("#pr-resident option"); await p.selectOption("#pr-resident", "r7");
    await p.fill("#pr-amount", "30"); await p.fill("#pr-desc", "Barangay ID fee"); await p.fill("#pr-or", "OR-777");
    await p.click("#modalBody button[type=submit]");
    await p.waitForFunction(() => document.querySelector("#modalBody .form-error") && !document.querySelector("#modalBody .form-error").hidden);
    contains(await text(p, "#modalBody .form-error"), "official receipt number has already been used");
    eq((await dbOf(p)).payments.length, 1);
    await p.fill("#pr-or", "OR-778"); await p.click("#modalBody button[type=submit]"); await p.waitForSelector("#modalTitle:has-text('Payment recorded')");
  });

  await T("record: an 'other' payment needs a resident; saves against the resident with no request", async (p) => {
    await openPayments(p); await p.click("#payRecord"); await modalOpen(p);
    await p.selectOption("#pr-mode", "other");
    await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "Search for the resident");
    await p.fill("#pr-name", "o"); await p.click("#modalBody button:has-text('Search')"); contains(await text(p, "#modalBody .form-error"), "at least 2 letters");
    await p.fill("#pr-name", "zzzz"); await p.click("#modalBody button:has-text('Search')");
    await p.waitForFunction(() => document.querySelector("#modalBody .form-error").textContent.includes("No active resident"));
    await p.fill("#pr-name", "santos"); await p.click("#modalBody button:has-text('Search')"); await p.waitForSelector("#pr-resident option");
    await p.selectOption("#pr-resident", "r1"); await p.fill("#pr-amount", "25.50"); await p.selectOption("#pr-method", "gcash_manual"); await p.fill("#pr-desc", "Cedula");
    await p.click("#modalBody button[type=submit]"); await p.waitForSelector("#modalTitle:has-text('Payment recorded')");
    const pm = (await dbOf(p)).payments[0]; eq(pm.request_id, null); eq(pm.resident_id, "r1"); eq(pm.method, "gcash_manual"); eq(pm.service_name, null);
  });

  // ---------------- Void ----------------
  await T("void: needs a reason, can be backed out, is final, and removes the payment from totals", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db, a) => { db.payments.push(a.a, a.b); }, { a: pay("1", { amount: 100 }), b: pay("2", { amount: 40, description: "Permit" }) });
    await openPayments(p);
    contains(await text(p, "#payCards"), "₱140.00");
    await row(p, "PAY-2026-1").getByRole("button", { name: "Void…" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Void payment')"); contains(await text(p, "#modalBody .form-error"), "required");
    await p.fill("#modalBody textarea", "Entered twice by mistake"); await p.click("#modalBody button:has-text('Void payment')"); await modalGone(p);
    await p.waitForFunction(() => document.getElementById("payCards").textContent.includes("₱40.00"));
    const pm = (await dbOf(p)).payments.find(x => x.id === "1");
    eq(pm.status, "voided"); eq(pm.void_reason, "Entered twice by mistake"); eq(pm.voided_by, "u6");
    contains(await text(p, "#payCards"), "₱100.00 not counted");
    eq(await row(p, "PAY-2026-1").getByRole("button", { name: "Void…" }).count(), 0, "a voided payment cannot be voided again");
    contains(await text(p, "#payList"), "Entered twice by mistake");
  });

  await T("void then release: voiding the payment makes the secretary's release refused again", async (p) => {
    await openPayments(p); await p.click("#payRecord"); await modalOpen(p);
    await p.fill("#pr-ref", "BF-2026-0001"); await p.click("#modalBody button:has-text('Find request')"); await p.waitForSelector("#pr-found .found-card");
    await p.click("#modalBody button[type=submit]"); await p.waitForSelector("#modalTitle:has-text('Payment recorded')"); await p.click("#modalBody button:has-text('Done')");
    await row(p, "PAY-2026-0001").getByRole("button", { name: "Void…" }).click(); await modalOpen(p);
    await p.fill("#modalBody textarea", "Cheque bounced"); await p.click("#modalBody button:has-text('Void payment')"); await modalGone(p);
    await p.waitForFunction(() => JSON.parse(localStorage.mock_db).payments[0].status === "voided");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signIn(p, "sec@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await p.click(".tabs button:has-text('Approved')"); await p.waitForSelector("#reqList tbody tr:has-text('BF-2026-0001')");
    await row(p, "BF-2026-0001").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("Not paid yet"));
    await p.click("#modalBody button:has-text('Mark as released')"); await p.click("#modalBody button:has-text('Yes, released')");
    await p.waitForFunction(() => !document.querySelector("#modalBody .form-error").hidden);
    contains(await text(p, "#modalBody .form-error"), "recorded payment is required");
  });

  // ---------------- Payment status elsewhere ----------------
  await T("secretary sees paid / not paid / no fee on a request; the resident sees what is due and what was paid", async (p) => {
    await signIn(p, "sec@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await p.click(".tabs button:has-text('Approved')"); await p.waitForSelector("#reqList tbody tr:has-text('BF-2026-0001')");
    await row(p, "BF-2026-0001").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("Not paid yet"));
    contains(await text(p, "#modalBody"), "₱50.00 due"); await p.keyboard.press("Escape");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    await p.click('.nav-item[data-view="requests"]'); await p.waitForSelector("#requestList .row-more"); await p.click("#requestList .row-more");
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("Online payment is not available"));
    contains(await text(p, "#modalBody"), "₱50.00 due"); await p.keyboard.press("Escape");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await p.evaluate(() => { const d = JSON.parse(localStorage.mock_db); d.payments.push({ id: "pp", reference_no: "PAY-2026-0077", request_id: "req0", resident_id: "r1", payer_name: "Maria Santos", amount: 50, method: "cash", status: "recorded", paid_at: new Date().toISOString(), recorded_by: "u6" }); localStorage.mock_db = JSON.stringify(d); });
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    await p.click('.nav-item[data-view="requests"]'); await p.waitForSelector("#requestList .row-more"); await p.click("#requestList .row-more");
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("Paid ₱50.00"));
    contains(await text(p, "#modalBody"), "PAY-2026-0077");
    await p.keyboard.press("Escape");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signIn(p, "sec@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await p.click(".tabs button:has-text('Approved')"); await row(p, "BF-2026-0001").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("Paid · record PAY-2026-0077"));
  });

  await T("a resident cannot see anyone else's payments", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db, a) => { db.payments.push(a); }, { id: "po", reference_no: "PAY-2026-0099", request_id: "reqO", resident_id: "r7", payer_name: "Olivia Other", amount: 50, method: "cash", status: "recorded", paid_at: new Date().toISOString(), recorded_by: "u6" });
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    const seen = await p.evaluate(async () => { const m = window.supabase.createClient("https://mock.supabase.co", "k", { auth: { storage: localStorage } }); const r = await m.from("payments").select("reference_no"); return r.data.map(x => x.reference_no); });
    eq(seen.length, 0, "this resident has no payments of their own");
  });

  // ---------------- List, filters, summary ----------------
  await T("list: date range, status, method and search filters; totals and breakdowns are exact", async (p) => {
    await p.go("/login.html");
    const today = new Date().toISOString(), old = new Date(Date.now() - 40 * 86400e3).toISOString();
    await patchDb(p, (db, a) => { db.payments.push(...a); }, [
      pay("1", { amount: 0.1, paid_at: today, service_name: "Barangay Clearance", payer_name: "Ana Lopez" }),
      pay("2", { amount: 0.2, paid_at: today, method: "gcash_manual", service_name: "Barangay Clearance", payer_name: "Ben Cruz", or_number: "OR-55" }),
      pay("3", { amount: 500, paid_at: today, method: "bank_transfer_manual", status: "voided", void_reason: "Bounced", voided_at: today, payer_name: "Cora Diaz" }),
      pay("4", { amount: 1000, paid_at: old, payer_name: "Old Payer" })]);
    await openPayments(p);
    eq(await p.locator("#payList tbody tr").count(), 3, "old payment is outside the default month range... or inside; checked below");
    contains(await text(p, "#payCards"), "₱0.30");                                  // 0.1 + 0.2 is exactly 0.30
    const cards = await text(p, "#payCards"); contains(cards, "₱500.00 not counted");
    contains(await text(p, "#paySummary"), "GCash"); contains(await text(p, "#paySummary"), "Barangay Clearance");
    await p.selectOption("#payStatus", "voided"); await p.waitForFunction(() => document.querySelectorAll("#payList tbody tr").length === 1);
    contains(await text(p, "#payList"), "Cora Diaz"); await p.selectOption("#payStatus", "");
    await p.waitForFunction(() => document.querySelectorAll("#payList tbody tr").length === 3);
    await p.selectOption("#payMethod", "gcash_manual"); await p.waitForFunction(() => document.querySelectorAll("#payList tbody tr").length === 1);
    await p.selectOption("#payMethod", ""); await p.fill("#paySearch", "OR-55"); await p.waitForFunction(() => document.querySelectorAll("#payList tbody tr").length === 1);
    contains(await text(p, "#payList"), "Ben Cruz"); await p.fill("#paySearch", "zzz"); await p.waitForSelector("#payList .empty-state:has-text('No payments match')");
    await p.fill("#paySearch", "");
    const from = new Date(Date.now() - 60 * 86400e3 + 8 * 3600e3).toISOString().slice(0, 10);
    await p.fill("#payFrom", from); await p.waitForFunction(() => document.querySelectorAll("#payList tbody tr").length === 4);
    contains(await text(p, "#payCards"), "₱1,000.30");
    await p.fill("#payFrom", manilaToday()); await p.fill("#payTo", from); await p.waitForFunction(() => !document.getElementById("payError").hidden);
    contains(await text(p, "#payError"), "must not be after");
  });

  await T("list: paging through many payments", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db) => { for (let i = 1; i <= 30; i++) db.payments.push({ id: "b" + i, reference_no: "PAY-2026-B" + String(i).padStart(2, "0"), request_id: null, resident_id: "r1", payer_name: "Bulk " + i, service_name: null, description: "Bulk payment", amount: 1, method: "cash", transaction_ref: null, or_number: null, status: "recorded", paid_at: new Date(Date.now() - i * 60000).toISOString(), recorded_by: "u6", void_reason: null }); });
    await openPayments(p);
    contains(await text(p, "#payPager"), "Showing 1–25 of 30"); contains(await text(p, "#payCards"), "₱30.00");
    await p.click("#payPager button:has-text('Next')"); await p.waitForFunction(() => document.getElementById("payPager").textContent.includes("26–30"));
    eq(await p.locator("#payList tbody tr").count(), 5);
  });

  // ---------------- Print and export ----------------
  await T("print record: says it is not an official receipt, shows VOIDED when voided, and is logged first", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db, a) => { db.payments.push(a.a, a.b); }, { a: pay("1", { or_number: "OR-100", transaction_ref: "GC-1", amount: 50, description: "Barangay Clearance fee (BF-2026-0001)" }), b: pay("2", { status: "voided", void_reason: "Wrong payer", voided_at: new Date().toISOString() }) });
    await openPayments(p);
    await row(p, "PAY-2026-1").getByRole("button", { name: "Print" }).click(); await modalOpen(p);
    const sheet = await text(p, "#modalBody .print-sheet");
    contains(sheet, "PAYMENT RECORD"); contains(sheet, "PAY-2026-1"); contains(sheet, "OR-100"); contains(sheet, "Maria Santos"); contains(sheet, "₱50.00"); contains(sheet, "GC-1");
    contains(sheet, "This is not an official receipt"); contains(sheet, "Barangay Treasurer"); ok(!sheet.includes("Not valid without the barangay's official seal"), "certificate footer must not appear");
    await p.evaluate(() => { window.print = () => { window.__printed = document.getElementById("printArea").innerText; }; });
    await p.click("#modalBody button:has-text('Print')"); await p.waitForFunction(() => window.__printed);
    const log = (await dbOf(p)).audit_log.find(a => a.action === "payment.print"); ok(log && log.record_id === "1" && log.actor_id === "u6", "print logged with the record id");
    await p.keyboard.press("Escape");
    await row(p, "PAY-2026-2").getByRole("button", { name: "Print" }).click(); await modalOpen(p);
    contains(await text(p, "#modalBody .print-sheet"), "STATUS: VOIDED. Reason: Wrong payer");
  });

  await T("print record: if the log entry cannot be written, nothing is printed", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db, a) => { db.payments.push(a); }, pay("1"));
    await openPayments(p);
    await row(p, "PAY-2026-1").getByRole("button", { name: "Print" }).click(); await modalOpen(p);
    await p.evaluate(() => { window.__printed = false; window.print = () => { window.__printed = true; }; const d = JSON.parse(localStorage.mock_db); d.profiles.find(x => x.id === "u6").role = "official"; localStorage.mock_db = JSON.stringify(d); });
    await p.click("#modalBody button:has-text('Print')"); await p.waitForFunction(() => !document.querySelector("#modalBody .form-error").hidden);
    contains(await text(p, "#modalBody .form-error"), "cancelled"); eq(await p.evaluate(() => window.__printed), false);
  });

  await T("export: warns, is logged with the count, follows the filters, and defuses formulas", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db, a) => { db.payments.push(...a); }, [pay("1", { payer_name: "=HYPERLINK(\"http://evil\")", amount: 10.5, or_number: "OR-1" }), pay("2", { status: "voided", void_reason: "Wrong, really", voided_at: new Date().toISOString(), amount: 5 }), pay("3", { paid_at: new Date(Date.now() - 50 * 86400e3).toISOString() })]);
    await openPayments(p); await p.selectOption("#payStatus", ""); await p.click("#payExport"); await modalOpen(p);
    contains(await text(p, "#modalBody"), "names and amounts");
    const [download] = await Promise.all([p.waitForEvent("download"), p.click("#modalBody button:has-text('Download CSV')")]);
    const csv = fs.readFileSync(await download.path(), "utf8");
    ok(/^payments-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/.test(download.suggestedFilename()), "file name: " + download.suggestedFilename());
    contains(csv, "Record no.,OR no."); contains(csv, "'=HYPERLINK"); ok(!/(^|,)=HYPERLINK/m.test(csv), "formula must not start a cell");
    contains(csv, "10.50"); contains(csv, '"Wrong, really"'); eq(csv.trim().split("\r\n").length, 3, "header + 2 payments in this month (old one excluded)");
    const log = (await dbOf(p)).audit_log.find(a => a.action === "payment.export"); ok(log && log.details.count === 2 && log.actor_id === "u6", "export logged");
  });

  // ---------------- Fees ----------------
  await T("fees: the treasurer changes a fee only; checks apply; existing requests keep their fee; residents see the new fee", async (p) => {
    await signIn(p); await view(p, "s-fees"); await waitTable(p, "feeList");
    contains(await text(p, "#feeList"), "Barangay Clearance"); contains(await text(p, "#feeList"), "₱50.00");
    const rowEl = row(p, "Barangay Clearance");
    await rowEl.locator("button:has-text('Save fee')").click(); contains(await text(p, "#feeList .form-error:not([hidden])"), "has not changed");
    await rowEl.locator("input[type=number]").fill("-1"); await rowEl.locator("button:has-text('Save fee')").click(); contains(await text(p, "#feeList .form-error:not([hidden])"), "Enter a fee");
    await rowEl.locator("input[type=number]").fill("75.5"); await rowEl.locator("button:has-text('Save fee')").click();
    await p.waitForFunction(() => document.getElementById("feeList").textContent.includes("₱75.50"));
    const db = await dbOf(p);
    eq(db.document_types.find(t => t.id === "dt1").fee, 75.5); eq(db.document_types.find(t => t.id === "dt1").name, "Barangay Clearance", "nothing else changed");
    eq(db.document_requests.find(r => r.id === "req0").fee_amount, 50, "the existing request keeps its original fee");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    await p.click('.nav-item[data-view="documents"]'); await p.waitForSelector("#serviceGrid .service-card");
    contains(await text(p, "#serviceGrid"), "₱75.50");
  });

  // ---------------- Safety and phones ----------------
  await T("security: HTML in payer names and descriptions is shown as text and never runs", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db, a) => { db.payments.push(a); }, pay("1", { payer_name: "<img src=x onerror=window.__x=1>", description: "<script>window.__x=2</script>", void_reason: null }));
    await openPayments(p);
    contains(await text(p, "#payList"), "<img src=x"); contains(await text(p, "#payList"), "<script>window.__x=2</script>");
    await row(p, "PAY-2026-1").getByRole("button", { name: "Print" }).click(); await modalOpen(p);
    contains(await text(p, "#modalBody .print-sheet"), "<img src=x");
    eq(await p.evaluate(() => window.__x), undefined); eq(await p.locator("#payList img, #modalBody img").count(), 0);
  });

  await T("phone width: payments and fees fit the screen, and the record form is usable", async (p) => {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.go("/login.html");
    await patchDb(p, (db, a) => { db.payments.push(a); }, pay("1"));
    await openPayments(p);
    for (const v of ["queue", "s-payments", "s-fees"]) {
      await view(p, v); await p.waitForTimeout(300);
      const w = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, view: window.innerWidth }));
      ok(w.page <= w.view + 1, `${v} is ${w.page}px wide on a ${w.view}px screen`);
    }
    await view(p, "s-payments"); await p.click("#payRecord"); await modalOpen(p);
    const m = await p.evaluate(() => { const r = document.querySelector("#modal .modal").getBoundingClientRect(); return { right: r.right, w: window.innerWidth }; });
    ok(m.right <= m.w + 1, "record form fits the phone screen: " + JSON.stringify(m));
  });

  // ---------------- Screenshots ----------------
  const shots = path.join(__dirname, "screenshots"); fs.mkdirSync(shots, { recursive: true });
  for (const [label, w, h] of [["desktop", 1280, 900], ["mobile", 390, 844]]) {
    const p = await newPage(browser, base, { viewport: { width: w, height: h } });
    await p.go("/login.html");
    const now = new Date().toISOString();
    await patchDb(p, (db, a) => { db.payments.push(...a); }, [pay("0001", { amount: 50, service_name: "Barangay Clearance", or_number: "0012345" }), pay("0002", { amount: 30, method: "gcash_manual", payer_name: "Olivia Other", resident_id: "r7", service_name: "Certificate of Residency", or_number: "0012346" }), pay("0003", { amount: 100, status: "voided", void_reason: "Entered twice", voided_at: now })]);
    await signIn(p, "treas@x.test");
    await view(p, "s-payments"); await p.waitForSelector("#payList tbody tr"); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(shots, `r6-payments-${label}.png`), fullPage: true });
    await p.click("#payRecord"); await modalOpen(p); await p.fill("#pr-ref", "BF-2026-0001"); await p.click("#modalBody button:has-text('Find request')"); await p.waitForSelector("#pr-found .found-card");
    await p.screenshot({ path: path.join(shots, `r6-record-${label}.png`) });
    await p.keyboard.press("Escape"); await view(p, "s-fees"); await p.waitForSelector("#feeList tbody tr"); await p.waitForTimeout(200);
    await p.screenshot({ path: path.join(shots, `r6-fees-${label}.png`), fullPage: true });
    await p.context().close();
  }

  await browser.close(); server.close();
  process.exit(report(results) ? 1 : 0);
})();
