// Browser tests for the staff workspace, run against BarangayFlow/demo/demo-supabase.js.
// They prove the PAGE logic (menus per role, what is sent, how errors and results appear).
// They do NOT prove the real database rules or Row Level Security.
// Run:  node tests/staff-ui.cjs
const fs = require("fs"), path = require("path");
const { chromium, startServer, newPage, login, dbOf, patchDb, eq, ok, contains, makeRunner, report, PW } = require("./harness.cjs");

const manilaToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nextDow = (dow, minAhead = 3) => { let d = addDays(manilaToday(), minAhead); while (new Date(d + "T00:00:00Z").getUTCDay() !== dow) d = addDays(d, 1); return d; };
const text = (p, sel) => p.textContent(sel);
const view = (p, id) => p.click(`.nav-item[data-view="${id}"]`);
const toastText = (p) => p.textContent("#toastMessage");
const row = (p, needle) => p.locator(".data-table tbody tr", { hasText: needle });
const modalOpen = (p) => p.waitForSelector("#modal.show");
const modalGone = (p) => p.waitForFunction(() => !document.getElementById("modal").classList.contains("show"));
const menu = async (p) => (await p.locator("#staffNav .nav-item span").allTextContents());

async function signInStaff(p, email) {
  await login(p, email);
  await p.waitForURL("**/staff.html");
  await p.waitForSelector("body:not(.guarding)");
  await p.waitForSelector("#queueCards > *, #queueNote:not([hidden])");
}
const waitTable = (p, listId) => p.waitForSelector(`#${listId} .data-table tbody tr, #${listId} .empty-state:not(:has-text("Loading"))`);

(async () => {
  const { server, base } = await startServer();
  const browser = await chromium.launch();
  const results = [];
  const T = makeRunner(browser, base, results);

  // ---------------- Menus and queue by role ----------------
  await T("menus: each role sees only its own screens", async (p) => {
    await signInStaff(p, "sec@x.test");
    const sec = await menu(p);
    for (const m of ["Dashboard", "Requests", "Residents", "Verify accounts", "Concerns", "Appointments", "Announcements", "Document services"]) ok(sec.includes(m), "secretary should see " + m);
    for (const m of ["Accounts & roles", "Office schedule", "Activity log"]) ok(!sec.includes(m), "secretary must not see " + m);
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "admin@x.test"); eq((await menu(p)).length, 13, "admin sees every screen");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "off@x.test");
    eq((await menu(p)).join("|"), "Dashboard|Concerns|Announcements|Reports");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "treas@x.test");
    eq((await menu(p)).join("|"), "Dashboard|Payments|Document fees|Reports");
    contains(await text(p, "#queueCards"), "Collected today"); ok(!(await text(p, "#queueCards")).includes("Requests to review"), "treasurer must not see request counts");
  });

  await T("work queue: real counts for the secretary; officials see concerns only", async (p) => {
    await signInStaff(p, "sec@x.test");
    const cards = await text(p, "#queueCards");
    contains(cards, "Requests to review"); contains(cards, "Accounts waiting for checking"); contains(cards, "Open concerns");
    eq((await p.locator("#queueCards .queue-card", { hasText: "Requests to review" }).locator("b").textContent()), "1");
    eq((await p.locator("#queueCards .queue-card", { hasText: "Approved, awaiting release" }).locator("b").textContent()), "1");
    eq((await p.locator("#queueCards .queue-card", { hasText: "Accounts waiting" }).locator("b").textContent()), "1");
    eq((await p.locator("#queueCards .queue-card", { hasText: "Open concerns" }).locator("b").textContent()), "1");
    await p.click(".queue-card:has-text('Accounts waiting')"); await p.waitForSelector("#s-verify.active");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "off@x.test");
    const off = await text(p, "#queueCards");
    contains(off, "Open concerns"); ok(!off.includes("Requests to review"), "official must not see request counts");
  });

  // ---------------- Residents ----------------
  await T("residents: list, search, status filter", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-residents"); await waitTable(p, "resList");
    eq(await p.locator("#resList .data-table tbody tr").count(), 4);
    contains(await text(p, "#resPager"), "Showing 1–4 of 4");
    await p.fill("#resSearch", "olivia"); await p.waitForFunction(() => document.querySelectorAll("#resList tbody tr").length === 1);
    contains(await text(p, "#resList"), "Other, Olivia");
    await p.fill("#resSearch", "zzz"); await p.waitForSelector("#resList .empty-state:has-text('No residents match')");
    await p.fill("#resSearch", ""); await p.waitForFunction(() => document.querySelectorAll("#resList tbody tr").length === 4);
    await p.selectOption("#resStatus", "deceased"); await p.waitForSelector("#resList .empty-state:has-text('No residents match')");
  });

  await T("residents: paging through many records", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db) => { for (let i = 1; i <= 45; i++) db.residents.push({ id: "bulk" + i, profile_id: null, first_name: "Test" + String(i).padStart(2, "0"), middle_name: null, last_name: "Zeta", suffix: null, birthdate: "1980-01-01", sex: "male", civil_status: "single", contact_number: null, occupation: null, purok: "Purok 9", street_address: "Bulk St " + i, residency_since: null, status: "active", household_id: null, is_household_head: false }); });
    await signInStaff(p, "sec@x.test"); await view(p, "s-residents"); await waitTable(p, "resList");
    contains(await text(p, "#resPager"), "Showing 1–20 of 49");
    ok(await p.locator("#resPager button:has-text('Previous')").isDisabled(), "Previous is disabled on page 1");
    await p.click("#resPager button:has-text('Next')"); await p.waitForFunction(() => document.getElementById("resPager").textContent.includes("21–40"));
    await p.click("#resPager button:has-text('Next')"); await p.waitForFunction(() => document.getElementById("resPager").textContent.includes("41–49"));
    ok(await p.locator("#resPager button:has-text('Next')").isDisabled(), "Next is disabled on the last page");
  });

  await T("residents: add with validation, duplicate prevention, edit, phone rule", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-residents"); await waitTable(p, "resList");
    await p.click("#resAdd"); await modalOpen(p);
    await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "first name");
    await p.fill("#rf-first", "  Juan   "); await p.fill("#rf-last", "Dela Cruz"); await p.fill("#rf-birth", "1988-02-29");
    await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "sex");
    await p.selectOption("#rf-sex", "male"); await p.selectOption("#rf-civil", "married"); await p.fill("#rf-purok", "Purok 4"); await p.fill("#rf-street", "77 Bonifacio St");
    await p.fill("#rf-contact", "12345"); await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "mobile number");
    await p.fill("#rf-contact", "0917 555 1234"); await p.click("#modalBody button[type=submit]"); await modalGone(p);
    contains(await toastText(p), "added");
    const added = (await dbOf(p)).residents.find(r => r.last_name === "Dela Cruz");
    eq(added.first_name, "Juan", "name trimmed"); eq(added.contact_number, "09175551234"); eq(added.birthdate, "1988-02-29");
    // the same person again is refused
    await p.click("#resAdd"); await modalOpen(p);
    await p.fill("#rf-first", "juan"); await p.fill("#rf-last", "DELA CRUZ"); await p.fill("#rf-birth", "1988-02-29");
    await p.selectOption("#rf-sex", "male"); await p.selectOption("#rf-civil", "single"); await p.fill("#rf-purok", "P"); await p.fill("#rf-street", "Elsewhere");
    await p.click("#modalBody button[type=submit]");
    await p.waitForFunction(() => !document.querySelector("#modalBody .form-error").hidden);
    contains(await text(p, "#modalBody .form-error"), "already recorded");
    eq((await dbOf(p)).residents.filter(r => r.last_name.toLowerCase() === "dela cruz").length, 1);
    await p.keyboard.press("Escape");
    // edit
    await p.fill("#resSearch", "dela"); await p.waitForFunction(() => document.querySelectorAll("#resList tbody tr").length === 1);
    await row(p, "Dela Cruz").getByRole("button", { name: "Edit" }).click(); await modalOpen(p);
    eq(await p.inputValue("#rf-first"), "Juan"); await p.fill("#rf-occ", "Carpenter"); await p.click("#modalBody button[type=submit]"); await modalGone(p);
    eq((await dbOf(p)).residents.find(r => r.last_name === "Dela Cruz").occupation, "Carpenter");
  });

  await T("residents: a new household can be created and chosen", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-residents"); await waitTable(p, "resList");
    await p.click("#resHousehold"); await modalOpen(p);
    await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "purok");
    await p.fill("#hh-no", "HH-0001"); await p.fill("#hh-purok", "Purok 5"); await p.fill("#hh-street", "3 Quezon Rd"); await p.click("#modalBody button[type=submit]"); await modalGone(p);
    await p.click("#resAdd"); await modalOpen(p);
    await p.waitForFunction(() => document.querySelectorAll("#rf-household option").length === 2);
    contains(await text(p, "#rf-household"), "HH-0001 · 3 Quezon Rd, Purok 5");
  });

  await T("residents: export is warned, recorded in the log, and spreadsheet formulas are defused", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db) => { db.residents[0].first_name = "=HYPERLINK(\"http://evil\")"; });
    await signInStaff(p, "sec@x.test"); await view(p, "s-residents"); await waitTable(p, "resList");
    await p.click("#resExport"); await modalOpen(p);
    contains(await text(p, "#modalBody"), "personal information");
    const [download] = await Promise.all([p.waitForEvent("download"), p.click("#modalBody button:has-text('Download CSV')")]);
    const csv = fs.readFileSync(await download.path(), "utf8");
    ok(download.suggestedFilename().startsWith("residents-") && download.suggestedFilename().endsWith(".csv"), "file name");
    contains(csv, "Last name,First name"); contains(csv, "'=HYPERLINK"); ok(!/(^|,)=HYPERLINK/m.test(csv), "formula must not start a cell");
    eq(csv.trim().split("\r\n").length, 5, "header + 4 residents");
    const entry = (await dbOf(p)).audit_log.find(a => a.action === "resident.export");
    ok(entry && entry.details.count === 4 && entry.actor_id === "u4", "export is logged with count and actor");
  });

  // ---------------- Verification ----------------
  await T("verify: link a sign-up to a resident record, then that person can use the resident app", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-verify"); await waitTable(p, "verifyList");
    contains(await text(p, "#verifyList"), "Pedro Pending");
    await row(p, "Pedro Pending").getByRole("button", { name: "Verify…" }).click(); await modalOpen(p);
    await p.waitForSelector("#modalBody select option");
    await p.click("#modalBody button:has-text('Link and activate')"); contains(await text(p, "#modalBody .form-error"), "Select the matching");
    await p.fill("#modalBody input[type=search]", "pending"); await p.waitForFunction(() => document.querySelectorAll("#modalBody select option").length === 1);
    await p.selectOption("#modalBody select", "r2");
    await p.click("#modalBody button:has-text('Link and activate')"); await modalGone(p);
    const db = await dbOf(p);
    eq(db.profiles.find(x => x.id === "u2").status, "active"); eq(db.residents.find(r => r.id === "r2").profile_id, "u2");
    ok(db.notifications.some(n => n.user_id === "u2" && n.title === "Account verified"), "resident is told");
    await p.waitForSelector("#verifyList .empty-state:has-text('No accounts are waiting')");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "pend@x.test"); await p.waitForURL("**/index.html");
    await p.waitForSelector("body:not(.guarding)");
  });

  await T("verify: with no unlinked records the secretary is told to add the resident first; suspending works", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db) => { db.residents.find(r => r.id === "r2").profile_id = "u99"; db.residents.find(r => r.id === "r3").profile_id = "u98"; });
    await signInStaff(p, "sec@x.test"); await view(p, "s-verify"); await waitTable(p, "verifyList");
    await row(p, "Pedro Pending").getByRole("button", { name: "Verify…" }).click(); await modalOpen(p);
    await p.waitForSelector("#modalBody .empty-state:has-text('no resident records without an account')");
    await p.click("#modalBody button:has-text('Go to Residents')"); await p.waitForSelector("#s-residents.active");
    await view(p, "s-verify"); await waitTable(p, "verifyList");
    await row(p, "Pedro Pending").getByRole("button", { name: "Suspend" }).click();
    await p.waitForSelector("#verifyList .empty-state:has-text('No accounts are waiting')");
    eq((await dbOf(p)).profiles.find(x => x.id === "u2").status, "suspended");
  });

  // ---------------- Requests ----------------
  await T("requests: reject needs a message; rejecting notifies the resident; closed tab shows it", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await row(p, "BF-2026-0900").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.waitForSelector("#modalBody .timeline li");
    contains(await text(p, "#modalBody"), "Olivia Other"); contains(await text(p, "#modalBody"), "5 Rizal Ave");
    await p.click("#modalBody button:has-text('Reject')"); contains(await text(p, "#modalBody .form-error"), "explaining why");
    await p.fill("#modalBody textarea", "The documents you provided are incomplete.");
    await p.click("#modalBody button:has-text('Reject')"); contains(await text(p, "#modalBody"), "The resident will be notified");
    await p.click("#modalBody button:has-text('Yes, reject')"); await modalGone(p);
    const db = await dbOf(p);
    const r = db.document_requests.find(x => x.reference_no === "BF-2026-0900");
    eq(r.status, "rejected"); eq(r.staff_remarks, "The documents you provided are incomplete."); eq(r.reviewed_by, "u4");
    ok(db.notifications.some(n => n.user_id === "u7" && n.body.includes("BF-2026-0900") && n.body.includes("rejected")), "resident notified");
    ok(db.audit_log.some(a => a.action === "request.status"), "logged");
    await p.click(".tabs button:has-text('Closed')"); await p.waitForSelector("#reqList tbody tr:has-text('BF-2026-0900')");
    contains(await text(p, "#reqList"), "Not approved");
  });

  await T("requests: review then approve; release is refused until a payment exists", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await row(p, "BF-2026-0900").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Start review')"); await modalGone(p);
    eq((await dbOf(p)).document_requests.find(x => x.reference_no === "BF-2026-0900").status, "under_review");
    await row(p, "BF-2026-0900").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    ok(await p.locator("#modalBody button:has-text('Start review')").count() === 0, "no second review button");
    await p.fill("#modalBody textarea", "Approved. Come after 2 PM."); await p.click("#modalBody button:has-text('Approve')"); await modalGone(p);
    eq((await dbOf(p)).document_requests.find(x => x.reference_no === "BF-2026-0900").status, "approved");
    // release: fee is 50 and there is no payment
    await p.click(".tabs button:has-text('Approved')"); await p.waitForSelector("#reqList tbody tr:has-text('BF-2026-0001')");
    await row(p, "BF-2026-0001").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Mark as released')"); await p.click("#modalBody button:has-text('Yes, released')");
    await p.waitForFunction(() => !document.querySelector("#modalBody .form-error").hidden);
    contains(await text(p, "#modalBody .form-error"), "recorded payment is required");
    eq((await dbOf(p)).document_requests.find(x => x.reference_no === "BF-2026-0001").status, "approved", "still approved");
    await p.keyboard.press("Escape");
    await patchDb(p, (db) => { db.payments.push({ id: "pay1", request_id: "req0", status: "recorded", amount: 50 }); });
    await row(p, "BF-2026-0001").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Mark as released')"); await p.click("#modalBody button:has-text('Yes, released')"); await modalGone(p);
    eq((await dbOf(p)).document_requests.find(x => x.reference_no === "BF-2026-0001").status, "released");
  });

  await T("print: only approved or released requests; sheet is filled in, logged first, and printed", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await row(p, "BF-2026-0900").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    eq(await p.locator("#modalBody button:has-text('Print certificate')").count(), 0, "submitted requests cannot be printed");
    await p.keyboard.press("Escape");
    await p.click(".tabs button:has-text('Approved')"); await p.waitForSelector("#reqList tbody tr:has-text('BF-2026-0001')");
    await row(p, "BF-2026-0001").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Print certificate')");
    await p.waitForSelector("#modalBody .print-sheet");
    const sheet = await text(p, "#modalBody .print-sheet");
    contains(sheet, "BARANGAY CLEARANCE"); contains(sheet, "Maria Lopez Santos"); contains(sheet, "12 Mabini St, Purok 3");
    contains(sheet, "Job application"); contains(sheet, "BF-2026-0001"); contains(sheet, "Test");
    ok(!sheet.includes("{{"), "no unfilled placeholders"); contains(sheet, "Not valid without the barangay's official seal");
    await p.evaluate(() => { window.print = () => { window.__printed = document.getElementById("printArea").innerText; }; });
    await p.click("#modalBody button:has-text('Print')");
    await p.waitForFunction(() => window.__printed);
    contains(await p.evaluate(() => window.__printed), "Maria Lopez Santos");
    const log = (await dbOf(p)).audit_log.find(a => a.action === "document.print");
    ok(log && log.record_id === "req0" && log.actor_id === "u4", "print logged");
    await p.waitForFunction(() => !document.getElementById("printArea"));
  });

  await T("print: the printed page contains only the certificate, in dark text on white, with the seal notice", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await p.click(".tabs button:has-text('Approved')"); await p.waitForSelector("#reqList tbody tr:has-text('BF-2026-0001')");
    await row(p, "BF-2026-0001").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Print certificate')"); await p.waitForSelector("#modalBody .print-sheet");
    await p.evaluate(() => { window.print = () => {}; });
    await p.click("#modalBody button:has-text('Print')");
    await p.emulateMedia({ media: "print" });                       // what the printer would receive
    await p.waitForFunction(() => document.getElementById("printArea"));
    const css = await p.evaluate(() => {
      const c = (sel) => getComputedStyle(document.querySelector(sel));
      return { shell: c(".app-shell").display, modal: c("#modal").display, area: c("#printArea").display, bodyBg: c("body").backgroundColor,
               head: c("#printArea .ps-head").color, body: c("#printArea .ps-body").color, title: c("#printArea .ps-title").color, foot: c("#printArea .ps-foot").color,
               text: document.getElementById("printArea").innerText };
    });
    eq(css.shell, "none", "the app is hidden when printing"); eq(css.modal, "none"); eq(css.area, "block"); eq(css.bodyBg, "rgb(255, 255, 255)");
    for (const part of ["head", "body", "title"]) eq(css[part], "rgb(17, 17, 17)", part + " text must be dark");
    eq(css.foot, "rgb(68, 68, 68)");
    contains(css.text, "BARANGAY CLEARANCE"); contains(css.text, "Maria Lopez Santos"); contains(css.text, "Not valid without the barangay's official seal");
  });

  await T("print: if the log entry cannot be written, nothing is printed", async (p) => {
    await signInStaff(p, "admin@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await p.click(".tabs button:has-text('Approved')"); await p.waitForSelector("#reqList tbody tr:has-text('BF-2026-0001')");
    await row(p, "BF-2026-0001").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Print certificate')"); await p.waitForSelector("#modalBody .print-sheet");
    await p.evaluate(() => { window.__printed = false; window.print = () => { window.__printed = true; }; });
    await p.evaluate(() => { const d = JSON.parse(localStorage.mock_db); d.profiles.find(x => x.id === "u9").role = "official"; localStorage.mock_db = JSON.stringify(d); });
    await p.click("#modalBody button:has-text('Print')");
    await p.waitForFunction(() => !document.querySelector("#modalBody .form-error").hidden);
    contains(await text(p, "#modalBody .form-error"), "cancelled");
    eq(await p.evaluate(() => window.__printed), false);
  });

  // ---------------- Concerns ----------------
  await T("concerns: officials see reports without the reporter's name; secretary sees it", async (p) => {
    await signInStaff(p, "off@x.test"); await view(p, "s-concerns"); await waitTable(p, "conList");
    contains(await text(p, "#conList"), "Kept private"); ok(!(await text(p, "#conList")).includes("Olivia"), "reporter hidden from officials");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "sec@x.test"); await view(p, "s-concerns"); await waitTable(p, "conList");
    contains(await text(p, "#conList"), "Olivia Other");
  });

  await T("concerns: assign, resolve needs an outcome, internal notes stay hidden from the resident", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-concerns"); await waitTable(p, "conList");
    await row(p, "CN-2026-0900").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.waitForSelector("#modalBody .empty-state:has-text('No notes yet')");
    await p.selectOption("#cn-status", "resolved"); await p.click("#modalBody button:has-text('Save changes')");
    contains(await text(p, "#modalBody .form-error"), "outcome");
    await p.selectOption("#cn-status", "in_progress"); await p.selectOption("#cn-assign", "u4");
    await p.click("#modalBody button:has-text('Save changes')"); await modalGone(p);
    let db = await dbOf(p); let c = db.concerns.find(x => x.id === "conO");
    eq(c.status, "in_progress"); eq(c.assigned_to, "u4");
    ok(db.notifications.some(n => n.user_id === "u7" && n.title === "Concern update"), "resident notified of status change");
    await row(p, "CN-2026-0900").waitFor(); contains(await text(p, "#conList"), "You");
    await row(p, "CN-2026-0900").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.fill("#cn-note", "Spoke with the neighbour; checking CCTV."); await p.check("#cn-internal"); await p.click("#modalBody button:has-text('Add note')");
    await p.waitForSelector("#modalBody .timeline li");
    await p.fill("#cn-note", "We are looking into this."); await p.uncheck("#cn-internal"); await p.click("#modalBody button:has-text('Add note')");
    await p.waitForFunction(() => document.querySelectorAll("#modalBody .timeline li").length === 2);
    contains(await text(p, "#modalBody .timeline"), "Internal note");
    db = await dbOf(p);
    eq(db.concern_updates.filter(n => n.is_internal).length, 1);
    ok(db.notifications.some(n => n.user_id === "u7" && n.title === "New response on your concern"), "public note notifies the resident");
    ok(!db.notifications.some(n => n.user_id === "u7" && n.body.includes("CCTV")), "internal note does not notify");
    await p.keyboard.press("Escape");
    await p.selectOption("#cn-status", "resolved").catch(() => {});
    await row(p, "CN-2026-0900").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.selectOption("#cn-status", "resolved"); await p.fill("#cn-resolution", "Resolved after a barangay mediation."); await p.click("#modalBody button:has-text('Save changes')"); await modalGone(p);
    eq((await dbOf(p)).concerns.find(x => x.id === "conO").status, "resolved");
    // the resident sees the public note and the outcome, never the internal note
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "other@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    await p.click('.nav-item[data-view="concerns"]'); await p.waitForSelector("#concernList .row-more"); await p.click("#concernList .row-more");
    await p.waitForSelector("#modalBody .timeline li");
    const seen = await text(p, "#modalBody"); contains(seen, "We are looking into this"); contains(seen, "barangay mediation"); ok(!seen.includes("CCTV"), "internal note leaked to the resident");
  });

  // ---------------- Appointments ----------------
  const futureAppt = (id, date, status = "pending") => ({ id, reference_no: "APPT-2026-" + id, booked_by: "u1", service_id: "s1", appointment_date: date, start_time: "10:00:00", end_time: "10:30:00", status, notes: "Bringing ID", staff_remarks: null, created_at: new Date().toISOString() });
  await T("appointments: confirm notifies; decline needs a reason; future visits cannot be marked done", async (p) => {
    await p.go("/login.html");
    const d1 = nextDow(2), d2 = nextDow(3), past = addDays(manilaToday(), -3);
    await patchDb(p, (db, a) => { db.appointments.push(a.f1, a.f2, a.past); }, { f1: futureAppt("901", d1), f2: futureAppt("902", d2), past: futureAppt("903", past, "confirmed") });
    await signInStaff(p, "sec@x.test"); await view(p, "s-appointments"); await waitTable(p, "apptList");
    contains(await text(p, "#apptList"), "APPT-2026-901");
    await row(p, "APPT-2026-901").getByRole("button", { name: "Confirm" }).click();
    await p.waitForFunction(() => !document.getElementById("apptList").textContent.includes("APPT-2026-901"));   // left the "to confirm" list
    let db = await dbOf(p); eq(db.appointments.find(a => a.id === "901").status, "confirmed");
    ok(db.notifications.some(n => n.user_id === "u1" && n.body.includes("APPT-2026-901") && n.body.includes("confirmed")), "resident notified");
    await row(p, "APPT-2026-902").getByRole("button", { name: "Decline…" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Decline')"); contains(await text(p, "#modalBody .form-error"), "required");
    await p.fill("#modalBody textarea", "Office training that morning."); await p.click("#modalBody button:has-text('Decline')"); await modalGone(p);
    await p.waitForFunction(() => JSON.parse(localStorage.mock_db).appointments.find(a => a.id === "902").status === "declined");
    db = await dbOf(p); eq(db.appointments.find(a => a.id === "902").staff_remarks, "Office training that morning.");
    await p.click(".tabs button:has-text('Upcoming')"); await p.waitForSelector("#apptList tbody tr:has-text('APPT-2026-901')");
    await row(p, "APPT-2026-901").getByRole("button", { name: "Completed" }).click();
    await p.waitForFunction(() => document.getElementById("toastMessage").textContent.includes("before it takes place"));
    eq((await dbOf(p)).appointments.find(a => a.id === "901").status, "confirmed", "unchanged");
    await p.click(".tabs button:has-text('Past or closed')"); await p.waitForSelector("#apptList tbody tr:has-text('APPT-2026-903')");
    await row(p, "APPT-2026-903").getByRole("button", { name: "No-show" }).click();
    await p.waitForFunction(() => document.querySelector("#apptList").textContent.includes("Missed"));
    eq((await dbOf(p)).appointments.find(a => a.id === "903").status, "no_show");
  });

  await T("appointments: closing a date, duplicate closures, removal; residents then see the closure", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-appointments"); await waitTable(p, "apptList");
    const date = nextDow(4, 5);
    await p.click("#closureAdd"); contains(await text(p, "#closureError"), "Choose a date");
    await p.fill("#closureDate", date); await p.fill("#closureReason", "x"); await p.click("#closureAdd"); contains(await text(p, "#closureError"), "reason");
    await p.fill("#closureReason", "Town fiesta"); await p.click("#closureAdd"); await p.waitForSelector("#closureList tbody tr:has-text('Town fiesta')");
    await p.fill("#closureDate", date); await p.fill("#closureReason", "Again"); await p.click("#closureAdd");
    await p.waitForFunction(() => !document.getElementById("closureError").hidden);
    eq((await dbOf(p)).office_closures.length, 1, "no duplicate");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    await p.click('.nav-item[data-view="appointments"]'); await p.waitForFunction(() => document.getElementById("officeHoursText").textContent !== "—");
    await p.fill("#appointmentDate", date); contains(await text(p, "#apptHint"), "Town fiesta");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "sec@x.test"); await view(p, "s-appointments"); await p.waitForSelector("#closureList tbody tr");
    await p.click("#closureList button:has-text('Remove')"); await p.click("#closureList button:has-text('Yes, remove')");
    await p.waitForSelector("#closureList .empty-state"); eq((await dbOf(p)).office_closures.length, 0);
  });

  // ---------------- Announcements ----------------
  await T("announcements: drafts stay hidden, publishing shows them to residents, officials are read-only", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-announcements"); await waitTable(p, "annList");
    await p.click("#annNew"); await modalOpen(p);
    await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "title");
    await p.fill("#an-title", "Water interruption Friday"); await p.fill("#an-body", "No water from 8 AM to 12 NN.\nStore water ahead.");
    await p.fill("#an-from", "2026-12-10T08:00"); await p.fill("#an-until", "2026-12-09T08:00"); await p.click("#modalBody button[type=submit]");
    contains(await text(p, "#modalBody .form-error"), "after the show time");
    await p.fill("#an-from", ""); await p.fill("#an-until", ""); await p.click("#modalBody button[type=submit]"); await modalGone(p);
    let a = (await dbOf(p)).announcements.find(x => x.title === "Water interruption Friday");
    eq(a.status, "draft"); eq(a.created_by, "u4"); eq(a.publish_at, null);
    await row(p, "Water interruption").waitFor(); contains(await text(p, "#annList"), "Draft");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)"); await p.waitForSelector("#bulletinBody > *");
    ok(!(await text(p, "#bulletinBody")).includes("Water interruption"), "draft must not be visible");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "sec@x.test"); await view(p, "s-announcements"); await waitTable(p, "annList");
    await row(p, "Water interruption").getByRole("button", { name: "Edit" }).click(); await modalOpen(p);
    const yesterday = addDays(manilaToday(), -1);       // a past time, so residents can already see it
    await p.selectOption("#an-status", "published"); await p.fill("#an-from", `${yesterday}T06:00`); await p.click("#modalBody button[type=submit]"); await modalGone(p);
    a = (await dbOf(p)).announcements.find(x => x.title === "Water interruption Friday");
    eq(a.status, "published"); eq(a.publish_at, new Date(`${yesterday}T06:00:00+08:00`).toISOString(), "Philippine time is converted correctly");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)"); await p.waitForSelector("#bulletinBody > *");
    await p.click("#statNoticesCard"); await modalOpen(p); contains(await text(p, "#modalBody"), "Water interruption Friday");
    await p.keyboard.press("Escape"); await modalGone(p);
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "off@x.test"); await view(p, "s-announcements"); await waitTable(p, "annList");
    ok(await p.isHidden("#annNew"), "officials cannot create announcements");
    ok((await p.locator("#annList button:has-text('Edit')").count()) === 0 && (await p.locator("#annList button:has-text('Delete')").count()) === 0, "officials get View only");
    await p.locator("#annList button:has-text('View')").first().click(); await modalOpen(p);
    ok(await p.isDisabled("#an-title"), "fields are read-only"); eq(await p.locator("#modalBody button[type=submit]").count(), 0);
  });

  await T("announcements: only an administrator can delete, and only after confirming", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-announcements"); await waitTable(p, "annList");
    eq(await p.locator("#annList button:has-text('Delete')").count(), 0, "secretary cannot delete");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "admin@x.test"); await view(p, "s-announcements"); await waitTable(p, "annList");
    await row(p, "Secret draft").getByRole("button", { name: "Delete" }).click(); contains(await text(p, "#annList"), "permanently");
    await p.click("#annList button:has-text('Keep it')"); eq((await dbOf(p)).announcements.length, 2);
    await row(p, "Secret draft").getByRole("button", { name: "Delete" }).click(); await p.click("#annList button:has-text('Yes, delete')");
    await p.waitForFunction(() => !document.getElementById("annList").textContent.includes("Secret draft"));
    eq((await dbOf(p)).announcements.length, 1);
  });

  // ---------------- Services ----------------
  await T("services: add with checks, duplicate code refused, edit fee, preview, hidden services leave the resident list", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-services"); await waitTable(p, "svcList");
    await p.click("#svcNew"); await modalOpen(p);
    await p.fill("#sv-code", "Bad Code"); await p.fill("#sv-name", "Good Moral"); await p.click("#modalBody button[type=submit]");
    contains(await text(p, "#modalBody .form-error"), "lowercase");
    await p.fill("#sv-code", "barangay_clearance"); await p.click("#modalBody button[type=submit]");
    await p.waitForFunction(() => !document.querySelector("#modalBody .form-error").hidden && document.querySelector("#modalBody .form-error").textContent.includes("already exists"));
    await p.fill("#sv-code", "good_moral"); await p.fill("#sv-fee", "-5"); await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "negative");
    await p.fill("#sv-fee", "40"); await p.fill("#sv-days", "99"); await p.click("#modalBody button[type=submit]"); contains(await text(p, "#modalBody .form-error"), "1 to 30");
    await p.fill("#sv-days", "3"); await p.fill("#sv-template", "This certifies that {{full_name}} is of good moral character."); 
    await p.click("#modalBody button:has-text('Preview with sample data')"); await p.waitForSelector("#modalBody .print-sheet");
    contains(await text(p, "#modalBody .print-sheet"), "JUAN A. DELA CRUZ"); await p.click("#modalBody button:has-text('Back to editing')");
    eq(await p.inputValue("#sv-code"), "good_moral", "form values kept after preview"); eq(await p.inputValue("#sv-fee"), "40");
    await p.click("#modalBody button[type=submit]"); await modalGone(p);
    eq((await dbOf(p)).document_types.find(t => t.code === "good_moral").fee, 40);
    await row(p, "Good Moral").getByRole("button", { name: "Edit" }).click(); await modalOpen(p);
    ok(await p.isDisabled("#sv-code"), "code cannot change"); await p.fill("#sv-fee", "60"); await p.uncheck("#sv-active"); await p.click("#modalBody button[type=submit]"); await modalGone(p);
    const t = (await dbOf(p)).document_types.find(x => x.code === "good_moral"); eq(t.fee, 60); eq(t.is_active, false);
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    await p.click('.nav-item[data-view="documents"]'); await p.waitForSelector("#serviceGrid .service-card");
    ok(!(await text(p, "#serviceGrid")).includes("Good Moral"), "hidden service must not be offered");
  });

  // ---------------- Administration ----------------
  await T("accounts: change a role after confirming; own account is locked; the change is logged", async (p) => {
    await signInStaff(p, "admin@x.test"); await view(p, "s-users"); await waitTable(p, "userList");
    await p.fill("#userSearch", "ada"); await p.waitForFunction(() => document.querySelectorAll("#userList tbody tr").length === 1);
    await p.click("#userList button:has-text('Manage')"); await modalOpen(p);
    contains(await text(p, "#modalBody"), "cannot change your own role"); ok(await p.isDisabled("#um-role"), "own role is locked");
    await p.keyboard.press("Escape");
    await p.fill("#userSearch", ""); await p.selectOption("#userRole", "resident"); await p.waitForFunction(() => document.querySelectorAll("#userList tbody tr").length >= 3);
    await row(p, "Olivia Other").getByRole("button", { name: "Manage" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Save')"); contains(await text(p, "#modalBody .form-error"), "Nothing has changed");
    await p.selectOption("#um-role", "official"); await p.click("#modalBody button:has-text('Save')");
    contains(await text(p, "#modalBody"), "Change Olivia Other's role to Barangay Official");
    await p.click("#modalBody button:has-text('Keep it')"); eq((await dbOf(p)).profiles.find(x => x.id === "u7").role, "resident");
    await p.click("#modalBody button:has-text('Save')"); await p.click("#modalBody button:has-text('Yes, change it')"); await modalGone(p);
    eq((await dbOf(p)).profiles.find(x => x.id === "u7").role, "official");
    await view(p, "s-audit"); await waitTable(p, "auditList");
    contains(await text(p, "#auditList"), "Account role or status changed"); contains(await text(p, "#auditList"), "Ada Admin");
  });

  await T("office schedule: validated hours and rules; opening Saturday gives residents Saturday slots", async (p) => {
    await signInStaff(p, "admin@x.test"); await view(p, "s-settings"); await p.waitForSelector("#settingsBody table");
    eq(await p.locator("#settingsBody tbody tr").count(), 7);
    const sat = p.locator("#settingsBody tbody tr").nth(6);
    await sat.locator("input[type=checkbox]").check();
    await sat.locator("input[type=time]").nth(0).fill("09:00"); await sat.locator("input[type=time]").nth(1).fill("08:00");
    await p.click("#settingsBody button:has-text('Save weekly hours')"); contains(await text(p, "#settingsBody .form-error"), "closing time");
    await sat.locator("input[type=time]").nth(1).fill("12:00");
    await sat.locator("input[type=time]").nth(2).fill("10:00"); await sat.locator("input[type=time]").nth(3).fill("");
    await p.click("#settingsBody button:has-text('Save weekly hours')"); contains(await text(p, "#settingsBody .form-error"), "both break times");
    await sat.locator("input[type=time]").nth(2).fill("");
    await p.click("#settingsBody button:has-text('Save weekly hours')"); await p.waitForSelector("#toast.show");
    contains(await toastText(p), "Residents will see");
    const h = (await dbOf(p)).office_hours.find(x => x.weekday === 6);
    eq(h.is_open, true); eq(h.open_time, "09:00"); eq(h.close_time, "12:00"); eq(h.break_start, null);
    await p.fill("#st-per", "99"); await p.click("#settingsBody button:has-text('Save appointment rules')"); contains(await text(p, "#settingsBody .form-error:not([hidden]) >> nth=-1"), "1 to 20");
    await p.fill("#st-per", "3"); await p.selectOption("#st-slot", "60"); await p.click("#settingsBody button:has-text('Save appointment rules')");
    await p.waitForFunction(() => document.getElementById("toastMessage").textContent.includes("future bookings"));
    const s = (await dbOf(p)).appointment_settings[0]; eq(s.max_per_slot, 3); eq(s.slot_minutes, 60);
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    await p.click('.nav-item[data-view="appointments"]'); await p.waitForFunction(() => document.getElementById("officeHoursText").textContent !== "—");
    contains(await text(p, "#officeHoursText"), "Sat, 9:00 AM – 12:00 PM");
    await p.fill("#appointmentDate", nextDow(6, 4)); await p.waitForFunction(() => document.querySelectorAll("#apptSlot option").length === 4);
    contains((await p.locator("#apptSlot option").allTextContents()).join("|"), "9:00 AM (3 left)");
  });

  await T("audit log: export and print entries appear with readable names", async (p) => {
    await signInStaff(p, "sec@x.test"); await view(p, "s-residents"); await waitTable(p, "resList");
    await p.click("#resExport"); await modalOpen(p);
    await Promise.all([p.waitForEvent("download"), p.click("#modalBody button:has-text('Download CSV')")]); await modalGone(p);
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await signInStaff(p, "admin@x.test"); await view(p, "s-audit"); await waitTable(p, "auditList");
    const log = await text(p, "#auditList");
    contains(log, "Resident list exported"); contains(log, "Ana Cruz"); contains(log, "4 record(s)");
  });

  // ---------------- Safety and phones ----------------
  await T("security: HTML in names, purposes and notes is shown as text and never runs", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db) => { db.residents.find(r => r.id === "r7").first_name = "<img src=x onerror=window.__x=1>"; db.document_requests.find(r => r.id === "reqO").purpose = "<script>window.__x=2</script>"; });
    await signInStaff(p, "sec@x.test"); await view(p, "s-residents"); await waitTable(p, "resList");
    contains(await text(p, "#resList"), "<img src=x");
    await view(p, "s-requests"); await waitTable(p, "reqList");
    await row(p, "BF-2026-0900").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    contains(await text(p, "#modalBody"), "<script>window.__x=2</script>");
    eq(await p.evaluate(() => window.__x), undefined, "nothing injected may run");
    eq(await p.locator("#resList img, #reqList img, #modalBody img").count(), 0);
  });

  await T("phone width: every staff screen fits and tables become labelled cards", async (p) => {
    await p.setViewportSize({ width: 390, height: 844 });
    await signInStaff(p, "admin@x.test");
    for (const v of ["queue", "s-requests", "s-residents", "s-verify", "s-concerns", "s-appointments", "s-announcements", "s-services", "s-payments", "s-reports", "s-users", "s-settings", "s-audit"]) {
      await view(p, v); await p.waitForTimeout(250);
      const w = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, view: window.innerWidth }));
      ok(w.page <= w.view + 1, `${v} is ${w.page}px wide on a ${w.view}px screen`);
    }
    await view(p, "s-residents"); await waitTable(p, "resList");
    eq(await p.evaluate(() => getComputedStyle(document.querySelector("#resList thead")).position), "absolute", "header row hidden on phones");
    eq(await p.evaluate(() => document.querySelector("#resList td").getAttribute("data-label")), "Name", "cells keep their labels");
  });

  // ---------------- Screenshots ----------------
  const shots = path.join(__dirname, "screenshots"); fs.mkdirSync(shots, { recursive: true });
  for (const [label, w, h] of [["desktop", 1280, 900], ["mobile", 390, 844]]) {
    const p = await newPage(browser, base, { viewport: { width: w, height: h } });
    await p.go("/login.html");
    await patchDb(p, (db) => { db.appointments.push({ id: "801", reference_no: "APPT-2026-801", booked_by: "u1", service_id: "s1", appointment_date: "2026-12-15", start_time: "10:00:00", end_time: "10:30:00", status: "pending", notes: "Bringing ID", staff_remarks: null, created_at: new Date().toISOString() }); });
    await signInStaff(p, "admin@x.test");
    for (const v of ["queue", "s-requests", "s-residents", "s-concerns", "s-appointments", "s-services", "s-users", "s-settings"]) {
      await view(p, v); await p.waitForTimeout(350);
      await p.screenshot({ path: path.join(shots, `r5-${v}-${label}.png`), fullPage: true });
    }
    await p.context().close();
  }

  await browser.close(); server.close();
  process.exit(report(results) ? 1 : 0);
})();
