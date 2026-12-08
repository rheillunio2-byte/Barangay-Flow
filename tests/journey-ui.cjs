// One complete story across every role, in the browser, against BarangayFlow/demo/demo-supabase.js:
//   a resident registers -> the secretary records and verifies them -> they request a certificate
//   -> it is approved -> they cannot receive it until the treasurer records the payment
//   -> it is released -> they report a concern -> an official handles it -> the admin sees it in the reports.
// It proves the screens work TOGETHER. It does not prove the real database rules (check those live).
// Run:  node tests/journey-ui.cjs
const { chromium, startServer, newPage, login, dbOf, patchDb, eq, ok, contains, makeRunner, report, PW } = require("./harness.cjs");

const text = (p, sel) => p.textContent(sel);
const view = (p, id) => p.click(`.nav-item[data-view="${id}"]`);
const modalOpen = (p) => p.waitForSelector("#modal.show");
const modalGone = (p) => p.waitForFunction(() => !document.getElementById("modal").classList.contains("show"));
const row = (p, needle) => p.locator(".data-table tbody tr", { hasText: needle });
const logout = async (p) => { await p.click("#logoutBtn"); await p.waitForURL("**/login.html"); };
const waitTable = (p, id) => p.waitForSelector(`#${id} .data-table tbody tr, #${id} .empty-state:not(:has-text("Loading"))`);
async function staffIn(p, email) {
  await login(p, email); await p.waitForURL("**/staff.html"); await p.waitForSelector("body:not(.guarding)");
  await p.waitForFunction(() => { const d = document.getElementById("dashPanels").textContent; return d.includes("Announcements") && !d.includes("Loading"); });
}
async function residentIn(p, email) {
  await login(p, email); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)"); await p.waitForSelector("#bulletinBody > *");
}

(async () => {
  const { server, base } = await startServer();
  const browser = await chromium.launch();
  const results = [];
  const T = makeRunner(browser, base, results);

  await T("journey: registration to a released, paid certificate, a handled concern, and the reports", async (p) => {
    // ---- 1. A new resident registers ----
    await p.go("/register.html");
    await p.fill("#fullName", "Juan Dela Cruz"); await p.fill("#email", "juan@x.test"); await p.fill("#password", PW); await p.fill("#confirm", PW);
    await p.check("#agree"); await p.click("#submitBtn"); await p.waitForSelector("#doneBox:not([hidden])");
    let db = await dbOf(p);
    const profile = db.profiles.find(x => x.email === "juan@x.test");
    eq(profile.role, "resident"); eq(profile.status, "pending", "a new account has no access yet");
    await patchDb(p, (d) => { d.users.find(u => u.email === "juan@x.test").confirmed = true; });       // the person clicks the email link

    // ---- 2. Until verified, the resident can sign in but cannot use any service ----
    await login(p, "juan@x.test"); await p.waitForURL("**/account-status.html");
    await p.waitForFunction(() => document.getElementById("statusTitle").textContent.includes("Waiting"));
    await p.go("/index.html"); await p.waitForURL("**/account-status.html");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");

    // ---- 3. The secretary records the resident and verifies the account ----
    await staffIn(p, "sec@x.test");
    contains(await text(p, "#queueCards"), "Accounts waiting for checking");
    await view(p, "s-residents"); await waitTable(p, "resList"); await p.click("#resAdd"); await modalOpen(p);
    await p.fill("#rf-first", "Juan"); await p.fill("#rf-last", "Dela Cruz"); await p.fill("#rf-birth", "1990-04-12");
    await p.selectOption("#rf-sex", "male"); await p.selectOption("#rf-civil", "married"); await p.fill("#rf-purok", "Purok 4"); await p.fill("#rf-street", "77 Bonifacio St");
    await p.click("#modalBody button[type=submit]"); await modalGone(p);
    await view(p, "s-verify"); await waitTable(p, "verifyList");
    await row(p, "Juan Dela Cruz").getByRole("button", { name: "Verify…" }).click(); await modalOpen(p);
    await p.waitForSelector("#modalBody select option");
    await p.fill("#modalBody input[type=search]", "dela cruz"); await p.waitForFunction(() => document.querySelectorAll("#modalBody select option").length === 1);
    await p.selectOption("#modalBody select", { index: 0 }); await p.click("#modalBody button:has-text('Link and activate')"); await modalGone(p);
    db = await dbOf(p); eq(db.profiles.find(x => x.email === "juan@x.test").status, "active");
    await logout(p);

    // ---- 4. The resident requests a Barangay Clearance (fee 50) ----
    await residentIn(p, "juan@x.test");
    contains(await text(p, "#welcomeName"), "Juan"); ok(await p.isVisible("#notificationDot"), "told that the account was verified");
    await view(p, "documents"); await p.waitForSelector("#serviceGrid .service-card");
    await p.selectOption("#documentType", "dt1"); await p.fill("#documentPurpose", "Job application"); await p.check("#documentConsent"); await p.click("#documentSubmit");
    await p.waitForSelector("#requests.active"); await p.waitForSelector("#requestList .table-row");
    contains(await text(p, "#toastMessage"), "BF-2026-0002");
    await p.click("#requestList .row-more"); await modalOpen(p);
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("Online payment is not available"));
    contains(await text(p, "#modalBody"), "₱50.00 due"); await p.keyboard.press("Escape");
    await logout(p);

    // ---- 5. The secretary approves; release is refused until it is paid ----
    await staffIn(p, "sec@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await row(p, "BF-2026-0002").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.fill("#modalBody textarea", "Approved. Pay at the treasurer, then pick it up."); await p.click("#modalBody button:has-text('Approve')"); await modalGone(p);
    await p.click(".tabs button:has-text('Approved')"); await row(p, "BF-2026-0002").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("Not paid yet"));
    await p.click("#modalBody button:has-text('Mark as released')"); await p.click("#modalBody button:has-text('Yes, released')");
    await p.waitForFunction(() => !document.querySelector("#modalBody .form-error").hidden);
    contains(await text(p, "#modalBody .form-error"), "recorded payment is required");
    await p.keyboard.press("Escape"); await modalGone(p);
    await logout(p);

    // ---- 6. The treasurer records the payment ----
    await staffIn(p, "treas@x.test"); await view(p, "s-payments"); await waitTable(p, "payList"); await p.click("#payRecord"); await modalOpen(p);
    await p.fill("#pr-ref", "BF-2026-0002"); await p.click("#modalBody button:has-text('Find request')"); await p.waitForSelector("#pr-found .found-card");
    contains(await text(p, "#pr-found"), "From: Juan Dela Cruz"); await p.fill("#pr-or", "0054321");
    await p.click("#modalBody button[type=submit]"); await p.waitForSelector("#modalTitle:has-text('Payment recorded')");
    contains(await text(p, "#modalBody"), "not an official receipt"); await p.click("#modalBody button:has-text('Done')"); await modalGone(p);
    await logout(p);

    // ---- 7. Now the secretary can print and release ----
    await staffIn(p, "sec@x.test"); await view(p, "s-requests"); await waitTable(p, "reqList");
    await p.click(".tabs button:has-text('Approved')"); await row(p, "BF-2026-0002").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("Paid · record PAY-2026-0001"));
    await p.click("#modalBody button:has-text('Print certificate')"); await p.waitForSelector("#modalBody .print-sheet");
    contains(await text(p, "#modalBody .print-sheet"), "Juan Dela Cruz"); contains(await text(p, "#modalBody .print-sheet"), "77 Bonifacio St, Purok 4");
    await p.evaluate(() => { window.print = () => { window.__printed = true; }; });
    await p.click("#modalBody button:has-text('Print')"); await p.waitForFunction(() => window.__printed);
    await p.keyboard.press("Escape"); await row(p, "BF-2026-0002").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Mark as released')"); await p.click("#modalBody button:has-text('Yes, released')"); await modalGone(p);
    await logout(p);

    // ---- 8. The resident sees the outcome; then reports a concern ----
    await residentIn(p, "juan@x.test"); await view(p, "requests"); await p.waitForSelector("#requestList .table-row");
    contains(await text(p, "#requestList"), "Released"); await p.click("#requestList .row-more");
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("Paid ₱50.00")); await p.keyboard.press("Escape");
    await view(p, "concerns"); await p.selectOption("#concernCategory", "sanitation"); await p.fill("#concernLocation", "Purok 4, near the creek");
    await p.fill("#concernDescription", "Garbage has not been collected for a week and the smell is getting worse."); await p.click("#concernSubmit");
    await p.waitForSelector("#concernList .request-row"); contains(await text(p, "#toastMessage"), "CN-2026-0001");
    await logout(p);

    // ---- 9. An official handles it; the reporter's name stays private ----
    await staffIn(p, "off@x.test"); await view(p, "s-concerns"); await waitTable(p, "conList");
    contains(await text(p, "#conList"), "Kept private"); ok(!(await text(p, "#conList")).includes("Juan"), "official must not see who reported");
    await row(p, "CN-2026-0001").getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.selectOption("#cn-assign", { label: "Assign to me" }); await p.selectOption("#cn-status", "resolved"); await p.fill("#cn-resolution", "Collection rescheduled and the area was cleaned.");
    await p.click("#modalBody button:has-text('Save changes')"); await modalGone(p);
    await logout(p);

    // ---- 10. The resident reads the outcome ----
    await residentIn(p, "juan@x.test"); await view(p, "concerns"); await p.waitForSelector("#concernList .row-more"); await p.click("#concernList .row-more");
    contains(await text(p, "#modalBody"), "Collection rescheduled and the area was cleaned."); await p.keyboard.press("Escape");
    ok(await p.isVisible("#notificationDot"), "notified about the concern and the released document");
    await p.click("#notificationBtn"); await modalOpen(p); contains(await text(p, "#modalBody"), "Concern update"); contains(await text(p, "#modalBody"), "Request update");
    await p.keyboard.press("Escape"); await logout(p);

    // ---- 11. The administrator sees all of it, without any names ----
    await staffIn(p, "admin@x.test"); await view(p, "s-reports"); await p.waitForFunction(() => { const b = document.getElementById("rpBody"); return b.textContent.length > 0 && !b.textContent.includes("Calculating"); });
    await p.click('#rpTabs .filter-tab:has-text("Finance")'); await p.waitForSelector("#rpBody .queue-card");
    contains(await text(p, "#rpBody"), "Total collected₱50.00"); contains(await text(p, "#rpBody"), "Barangay Clearance₱50.00");
    await p.click('#rpTabs .filter-tab:has-text("Concerns")'); contains(await text(p, "#rpBody"), "Resolved1");
    await view(p, "s-audit"); await waitTable(p, "auditList");
    const log = await text(p, "#auditList");
    for (const s of ["Request submitted", "Request status changed", "Payment recorded", "Concern submitted", "Concern updated", "Certificate printed", "Account role or status changed", "Resident added"]) contains(log, s);
    ok(!(await text(p, "#rpBody")).includes("Juan"), "reports hold no names");

    // ---- Final state of the data ----
    db = await dbOf(p);
    const req = db.document_requests.find(r => r.reference_no === "BF-2026-0002");
    eq(req.status, "released"); eq(req.fee_amount, 50);
    eq(db.payments.length, 1); eq(db.payments[0].or_number, "0054321"); eq(db.payments[0].payer_name, "Juan Dela Cruz");
    eq(db.concerns.find(c => c.reference_no === "CN-2026-0001").status, "resolved");
  });

  await browser.close(); server.close();
  process.exit(report(results) ? 1 : 0);
})();
