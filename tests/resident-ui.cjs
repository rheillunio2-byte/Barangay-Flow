// Browser tests for the resident screens, run against BarangayFlow/demo/demo-supabase.js.
// These prove the PAGE logic (what is shown, what is sent, how errors appear).
// They do NOT prove real database rules or Row Level Security.
// Run:  node tests/resident-ui.cjs
const fs = require("fs"), path = require("path");
const { chromium, startServer, newPage, login, dbOf, patchDb, eq, ok, contains, makeRunner, report, FILES } = require("./harness.cjs");

const manilaToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nextDow = (dow, minAhead = 3) => { let d = addDays(manilaToday(), minAhead); while (new Date(d + "T00:00:00Z").getUTCDay() !== dow) d = addDays(d, 1); return d; };
const text = (p, sel) => p.textContent(sel);

async function signIn(p, email = "res@x.test") {
  await login(p, email);
  await p.waitForURL("**/index.html");
  await p.waitForSelector("body:not(.guarding)");
  await p.waitForSelector("#recentRequests > *");
  await p.waitForSelector("#bulletinBody > *");
}
const view = (p, name) => p.click(`.nav-item[data-view="${name}"]`);
const toastText = (p) => p.textContent("#toastMessage");

(async () => {
  const { server, base } = await startServer();
  const browser = await chromium.launch();
  const results = [];
  const T = makeRunner(browser, base, results);

  // ---------------- Overview, privacy ----------------
  await T("overview: shows real numbers, recent request and bulletin (no leftover sample data, no drafts)", async (p) => {
    await signIn(p);
    eq(await text(p, "#statActiveNum"), "01"); eq(await text(p, "#statVisitsNum"), "00");
    eq(await text(p, "#statConcernsNum"), "00"); eq(await text(p, "#statNoticesNum"), "01");
    contains(await text(p, "#recentRequests"), "BF-2026-0001"); contains(await text(p, "#recentRequests"), "Approved");
    contains(await text(p, "#bulletinBody"), "Clean-up drive this Monday");
    const body = await text(p, "body");
    for (const old of ["BF-2026-0842", "APPT-2026-019", "R. Lunio", "Secret draft", "Preview build", "Maria C."]) ok(!body.includes(old), "should not contain: " + old);
    eq(await text(p, "#navRequestCount"), "1");
  });

  await T("privacy: another resident's requests, concerns and notifications never appear", async (p) => {
    await signIn(p);
    await view(p, "requests"); await p.waitForSelector("#requestList .table-row");
    ok(!(await text(p, "#requestList")).includes("BF-2026-0900"), "other's request visible");
    await view(p, "concerns"); await p.waitForSelector("#concernList > *");
    ok(!(await text(p, "#concernList")).includes("CN-2026-0900"), "other's concern visible");
    await p.click("#notificationBtn"); await p.waitForSelector("#modal.show");
    ok(!(await text(p, "#modalBody")).includes("Someone else's"), "other's notification visible");
  });

  await T("failed data load shows a message and the page keeps working", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db) => { db.failTable = "document_requests"; });
    await signIn(p);
    await p.waitForSelector("#toast.show");
    contains(await toastText(p), "Requests");
    contains(await text(p, "#recentRequests"), "No requests yet");
  });

  // ---------------- Notifications ----------------
  await T("notifications: unread dot, list, and marked read after opening", async (p) => {
    await signIn(p);
    ok(await p.isVisible("#notificationDot"), "dot should show");
    contains(await p.getAttribute("#notificationBtn", "aria-label"), "1 unread");
    await p.click("#notificationBtn"); await p.waitForSelector("#modal.show");
    contains(await text(p, "#modalBody"), "Request update: Barangay Clearance");
    await p.waitForFunction(() => document.getElementById("notificationDot").hidden);
    eq((await dbOf(p)).notifications.find(n => n.id === "n1").is_read, true);
    await p.click(".notif-item"); await p.waitForSelector("#requests.active");   // opens the linked screen
  });

  // ---------------- Requests ----------------
  await T("requests: list, filters with counts, details with progress and message; no cancel on approved", async (p) => {
    await signIn(p); await view(p, "requests"); await p.waitForSelector("#requestList .table-row");
    eq(await text(p, "#count-all"), "1"); eq(await text(p, "#count-approved"), "1"); eq(await text(p, "#count-progress"), "0");
    await p.click('.filter-tab[data-filter="progress"]');
    contains(await text(p, "#requestList"), "No requests in this group");
    await p.click('.filter-tab[data-filter="all"]');
    await p.click(".row-more"); await p.waitForSelector("#modal.show");
    await p.waitForSelector("#modalBody .timeline li");            // history loads after the pop-up opens
    const m = await text(p, "#modalBody");
    contains(m, "BF-2026-0001"); contains(m, "Job application"); contains(m, "Bring a valid ID");
    contains(m, "In review"); contains(m, "official once");
    eq(await p.locator("#modalBody .timeline li").count(), 3);
    eq(await p.locator("#modalBody button:has-text('Cancel this request')").count(), 0);
    await p.keyboard.press("Escape"); ok(!(await p.locator("#modal.show").count()), "Escape should close");
    eq(await p.evaluate(() => document.activeElement.className), "row-more", "focus returns to the button");
  });

  // ---------------- Document services & new request ----------------
  await T("documents: only active services, fees shown, 'Request now' preselects the type", async (p) => {
    await signIn(p); await view(p, "documents");
    eq(await p.locator("#serviceGrid .service-card").count(), 2);
    const grid = await text(p, "#serviceGrid");
    contains(grid, "₱50.00"); contains(grid, "No fee"); ok(!grid.includes("Retired Certificate"), "inactive service shown");
    await p.click("#serviceGrid .service-card:nth-child(2) button");
    eq(await p.inputValue("#documentType"), "dt2");
  });

  await T("new request: validation, then success creates a real record and opens the list", async (p) => {
    await signIn(p); await view(p, "documents");
    await p.click("#documentSubmit"); contains(await text(p, "#documentError"), "Choose the document");
    await p.selectOption("#documentType", "dt1"); await p.fill("#documentPurpose", "ab"); await p.click("#documentSubmit");
    contains(await text(p, "#documentError"), "purpose");
    await p.fill("#documentPurpose", "Employment requirement"); await p.click("#documentSubmit");
    contains(await text(p, "#documentError"), "confirm");
    await p.check("#documentConsent"); await p.click("#documentSubmit");
    await p.waitForSelector("#requests.active");
    contains(await toastText(p), "BF-2026-0002");
    await p.waitForSelector("#requestList .table-row >> nth=1");
    contains(await text(p, "#requestList"), "Submitted"); contains(await text(p, "#requestList"), "Est.");
    const db = await dbOf(p);
    const row = db.document_requests.find(r => r.reference_no === "BF-2026-0002");
    eq(row.resident_id, "r1"); eq(row.requested_by, "u1"); eq(row.status, "submitted"); eq(row.fee_amount, 50);
    eq(await text(p, "#count-progress"), "1");
  });

  await T("new request with a PDF: file is uploaded to the user's own folder and attached", async (p) => {
    await signIn(p); await view(p, "documents");
    await p.selectOption("#documentType", "dt2"); await p.fill("#documentPurpose", "Scholarship");
    await p.setInputFiles("#documentFile", FILES.pdf); await p.check("#documentConsent"); await p.click("#documentSubmit");
    await p.waitForSelector("#requests.active");
    const db = await dbOf(p);
    eq(db.attachments.length, 1); eq(db.attachments[0].mime_type, "application/pdf"); ok(db.attachments[0].storage_path.startsWith("u1/"), "path must start with user id");
    ok(db.uploads[0].path === db.attachments[0].storage_path, "upload and row must match");
    ok(!/[^a-z0-9._\/-]/i.test(db.uploads[0].path.replace(/^u1\/[0-9a-f-]{36}-/, "")), "file name must be sanitised");
  });

  await T("new request: a renamed program file is rejected BEFORE anything is created", async (p) => {
    await signIn(p); await view(p, "documents");
    await p.selectOption("#documentType", "dt1"); await p.fill("#documentPurpose", "Anything");
    await p.setInputFiles("#documentFile", FILES.exe); await p.check("#documentConsent"); await p.click("#documentSubmit");
    await p.waitForFunction(() => !document.getElementById("documentError").hidden);
    contains(await text(p, "#documentError"), "JPG, PNG or PDF");
    const db = await dbOf(p);
    eq(db.document_requests.filter(r => r.requested_by === "u1").length, 1, "no new request"); eq(db.uploads.length, 0);
  });

  await T("new request: upload failure is reported honestly; the request itself still exists", async (p) => {
    await signIn(p); await patchDb(p, (db) => { db.failUpload = true; });
    await view(p, "documents");
    await p.selectOption("#documentType", "dt1"); await p.fill("#documentPurpose", "Anything");
    await p.setInputFiles("#documentFile", FILES.png); await p.check("#documentConsent"); await p.click("#documentSubmit");
    await p.waitForSelector("#requests.active");
    contains(await toastText(p), "could not be attached");
    eq((await dbOf(p)).document_requests.filter(r => r.requested_by === "u1").length, 2);
  });

  await T("cancel a request: asks first, 'Keep it' backs out, confirming cancels", async (p) => {
    await signIn(p); await view(p, "documents");
    await p.selectOption("#documentType", "dt1"); await p.fill("#documentPurpose", "Cancel me"); await p.check("#documentConsent"); await p.click("#documentSubmit");
    await p.waitForSelector("#requestList .table-row >> nth=1");
    await p.locator("#requestList .table-row", { hasText: "BF-2026-0002" }).locator(".row-more").click();
    await p.click("button:has-text('Cancel this request')");
    contains(await text(p, "#modalBody"), "cannot be undone");
    await p.click("button:has-text('Keep it')");
    eq((await dbOf(p)).document_requests.find(r => r.reference_no === "BF-2026-0002").status, "submitted");
    await p.click("button:has-text('Cancel this request')"); await p.click("button:has-text('Yes, cancel request')");
    await p.waitForFunction(() => !document.getElementById("modal").classList.contains("show"));
    eq((await dbOf(p)).document_requests.find(r => r.reference_no === "BF-2026-0002").status, "cancelled");
    await p.waitForFunction(() => document.getElementById("count-closed").textContent === "1");
  });

  await T("unverified (unlinked) resident: requests disabled with an explanation; profile says so", async (p) => {
    await signIn(p, "unlinked@x.test"); await view(p, "documents");
    ok(await p.isVisible("#documentNotice"), "notice should show");
    ok(await p.isDisabled("#documentSubmit"), "submit should be disabled");
    await view(p, "profile");
    contains(await text(p, "#profileResidentInfo"), "not linked");
  });

  // ---------------- Concerns ----------------
  await T("concern: validation, submit with photo, appears in list, private details and follow-up note", async (p) => {
    await signIn(p); await view(p, "concerns");
    await p.click("#concernSubmit"); contains(await text(p, "#concernError"), "category");
    await p.selectOption("#concernCategory", "noise"); await p.fill("#concernLocation", "Purok 3 corner"); await p.fill("#concernDescription", "short");
    await p.click("#concernSubmit"); contains(await text(p, "#concernError"), "10 characters");
    await p.fill("#concernDescription", "Loud karaoke every night until 2 AM."); await p.setInputFiles("#concernFile", FILES.png);
    await p.click("#concernSubmit");
    await p.waitForSelector("#concernList .request-row");
    contains(await toastText(p), "CN-2026-0001");
    const db = await dbOf(p);
    const c = db.concerns.find(x => x.reference_no === "CN-2026-0001");
    eq(c.submitted_by, "u1"); eq(c.status, "submitted"); eq(db.attachments.length, 1); eq(db.attachments[0].concern_id, c.id);
    await p.click("#concernList .row-more"); await p.waitForSelector("#modal.show");
    await p.waitForFunction(() => document.getElementById("modalBody").textContent.includes("No updates yet"));   // updates load after the pop-up opens
    contains(await text(p, "#modalBody"), "Loud karaoke");
    await p.waitForSelector("#modalBody .file-link");
    await p.fill("#modalBody textarea", "It happened again last night."); await p.click("button:has-text('Send note')");
    await p.waitForSelector("#modalBody .timeline li");
    contains(await text(p, "#modalBody .timeline"), "You"); contains(await text(p, "#modalBody .timeline"), "happened again");
  });

  await T("concern: resolved concerns show the outcome and offer no follow-up box", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db) => { db.concerns.push({ id: "conR", reference_no: "CN-2026-0050", submitted_by: "u1", category: "sanitation", location: "Purok 3", description: "Garbage not collected for a week.", status: "resolved", resolution_notes: "Collection resumed on Monday.", resolved_at: "2026-11-25T02:00:00.000Z", created_at: "2026-11-20T02:00:00.000Z" }); });
    await signIn(p); await view(p, "concerns"); await p.waitForSelector("#concernList .row-more");
    await p.click("#concernList .row-more");
    contains(await text(p, "#modalBody"), "Collection resumed on Monday.");
    eq(await p.locator("#modalBody textarea").count(), 0);
  });

  await T("security: HTML typed by users or in announcements is shown as text, never run", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db) => { db.announcements[0].title = "<img src=x onerror=window.__xss=1>Bold <b>title</b>"; });
    await signIn(p);
    contains(await text(p, "#bulletinBody"), "<img src=x");
    await view(p, "concerns");
    await p.selectOption("#concernCategory", "other"); await p.fill("#concernLocation", "<script>window.__xss=2</script>");
    await p.fill("#concernDescription", "<img src=x onerror=window.__xss=3> description text"); await p.click("#concernSubmit");
    await p.waitForSelector("#concernList .request-row");
    await p.click("#concernList .row-more"); await p.waitForSelector("#modal.show");
    contains(await text(p, "#modalBody"), "<img src=x onerror=window.__xss=3>");
    eq(await p.evaluate(() => window.__xss), undefined, "no injected script may run");
    eq(await p.locator("#bulletinBody img, #modalBody img, #concernList img").count(), 0);
  });

  // ---------------- Appointments ----------------
  await T("appointments: office info, closed day and closure messages, slots skip lunch and show capacity", async (p) => {
    await signIn(p); await view(p, "appointments"); await p.waitForFunction(() => document.getElementById("officeHoursText").textContent !== "—");
    eq(await text(p, "#officeHoursText"), "Mon – Fri, 8:00 AM – 5:00 PM"); eq(await text(p, "#officeBreakText"), "12:00 PM – 1:00 PM");
    ok(["Open", "Closed"].includes(await text(p, "#officeStatusText")), "office status text");
    await p.fill("#appointmentDate", nextDow(0)); contains(await text(p, "#apptHint"), "closed on that day");
    ok(await p.isDisabled("#apptSlot"), "slots disabled on a closed day");
    const wed = nextDow(3);
    await patchDb(p, (db, d) => { db.office_closures.push({ closure_date: d, reason: "Town fiesta" }); }, wed);
    await p.reload(); await p.waitForSelector("body:not(.guarding)"); await view(p, "appointments");
    await p.waitForFunction(() => document.getElementById("officeHoursText").textContent !== "—");
    await p.fill("#appointmentDate", wed); contains(await text(p, "#apptHint"), "Town fiesta");
    const thu = nextDow(4);
    await p.fill("#appointmentDate", thu); await p.waitForFunction(() => document.querySelectorAll("#apptSlot option").length > 3);
    const opts = await p.locator("#apptSlot option").allTextContents();
    ok(opts.some(o => o.startsWith("8:00 AM")) && opts.some(o => o.startsWith("4:30 PM")), "first and last slots present");
    ok(!opts.some(o => o.startsWith("12:00 PM") || o.startsWith("12:30 PM")), "lunch break must be excluded");
    contains(opts.join("|"), "(1 left)");
  });

  await T("appointments: validation, booking, list, upcoming count, cancel with confirmation", async (p) => {
    await signIn(p); await view(p, "appointments"); await p.waitForFunction(() => document.getElementById("officeHoursText").textContent !== "—");
    await p.click("#apptSubmit"); contains(await text(p, "#apptError"), "service");
    await p.selectOption("#apptService", "s1"); await p.click("#apptSubmit"); contains(await text(p, "#apptError"), "date");
    const date = nextDow(2);
    await p.fill("#appointmentDate", date); await p.waitForFunction(() => document.querySelectorAll("#apptSlot option").length > 3);
    await p.click("#apptSubmit"); contains(await text(p, "#apptError"), "time");
    await p.selectOption("#apptSlot", "10:30:00"); await p.fill("#apptNotes", "Bringing my ID"); await p.click("#apptSubmit");
    await p.waitForSelector("#apptList .appointment-summary");
    contains(await toastText(p), "APPT-2026-0001");
    const row = await text(p, "#apptList");
    contains(row, "Document release / pickup"); contains(row, "10:30 AM – 11:00 AM"); contains(row, "Awaiting confirmation");
    const a = (await dbOf(p)).appointments[0];
    eq(a.booked_by, "u1"); eq(a.appointment_date, date); eq(a.start_time, "10:30:00"); eq(a.notes, "Bringing my ID");
    eq(await p.inputValue("#appointmentDate"), "", "form reset");
    await view(p, "overview"); eq(await text(p, "#statVisitsNum"), "01");
    await view(p, "appointments");
    await p.click("button:has-text('Cancel appointment')"); contains(await text(p, "#apptList"), "Cancel this appointment?");
    await p.click("button:has-text('Keep it')"); eq((await dbOf(p)).appointments[0].status, "pending");
    await p.click("button:has-text('Cancel appointment')"); await p.click("button:has-text('Yes, cancel')");
    await p.waitForFunction(() => document.getElementById("apptList").textContent.includes("Cancelled"));
    eq((await dbOf(p)).appointments[0].status, "cancelled");
    eq(await p.locator("button:has-text('Cancel appointment')").count(), 0);
  });

  await T("appointments: a slot taken by someone else meanwhile gives a clear error and refreshes the list", async (p) => {
    await signIn(p); await view(p, "appointments"); await p.waitForFunction(() => document.getElementById("officeHoursText").textContent !== "—");
    const date = nextDow(3);
    await p.selectOption("#apptService", "s2"); await p.fill("#appointmentDate", date);
    await p.waitForFunction(() => document.querySelectorAll("#apptSlot option").length > 3);
    await p.selectOption("#apptSlot", "09:00:00");
    await patchDb(p, (db, d) => { db.appointments.push({ id: "apX", reference_no: "APPT-2026-0900", booked_by: "u7", service_id: "s1", appointment_date: d, start_time: "09:00:00", end_time: "09:30:00", status: "confirmed", notes: null, staff_remarks: null, created_at: new Date().toISOString() }); }, date);
    await p.click("#apptSubmit");
    await p.waitForFunction(() => !document.getElementById("apptError").hidden);
    contains(await text(p, "#apptError"), "already full");
    await p.waitForFunction(() => [...document.querySelectorAll("#apptSlot option")].some(o => o.textContent.includes("9:00 AM (full)")));
    ok(await p.evaluate(() => [...document.querySelectorAll("#apptSlot option")].find(o => o.textContent.includes("(full)")).disabled), "full slot is disabled");
    eq((await dbOf(p)).appointments.filter(a => a.booked_by === "u1").length, 0);
  });

  await T("appointments: the limit on upcoming appointments is explained", async (p) => {
    await p.go("/login.html");
    await patchDb(p, (db, days) => { days.forEach((d, i) => db.appointments.push({ id: "m" + i, reference_no: "APPT-2026-010" + i, booked_by: "u1", service_id: "s1", appointment_date: d, start_time: "08:00:00", end_time: "08:30:00", status: "pending", notes: null, staff_remarks: null, created_at: new Date().toISOString() })); },
      [nextDow(1, 3), nextDow(2, 3), nextDow(4, 3)]);
    await signIn(p); await view(p, "appointments"); await p.waitForFunction(() => document.getElementById("officeHoursText").textContent !== "—");
    await p.selectOption("#apptService", "s1"); await p.fill("#appointmentDate", nextDow(5, 3));
    await p.waitForFunction(() => document.querySelectorAll("#apptSlot option").length > 3);
    await p.selectOption("#apptSlot", "14:00:00"); await p.click("#apptSubmit");
    await p.waitForFunction(() => !document.getElementById("apptError").hidden);
    contains(await text(p, "#apptError"), "already have 3");
  });

  // ---------------- Profile ----------------
  await T("profile: shows email and resident record; validates and saves name and phone", async (p) => {
    await signIn(p); await view(p, "profile");
    eq(await text(p, "#profileEmail"), "res@x.test"); contains(await text(p, "#profileResidentInfo"), "12 Mabini St");
    eq(await p.inputValue("#profileFullName"), "Maria Santos");
    await p.fill("#profileFullName", " "); await p.click("#profileSubmit"); contains(await text(p, "#profileError"), "full name");
    await p.fill("#profileFullName", "Maria L. Santos"); await p.fill("#profilePhone", "12345"); await p.click("#profileSubmit");
    contains(await text(p, "#profileError"), "mobile number");
    await p.fill("#profilePhone", "0917 123 4567"); await p.click("#profileSubmit");
    await p.waitForSelector("#toast.show"); contains(await toastText(p), "updated");
    const prof = (await dbOf(p)).profiles.find(x => x.id === "u1");
    eq(prof.full_name, "Maria L. Santos"); eq(prof.phone, "09171234567");
    eq(await text(p, "#profileName"), "Maria L. Santos"); eq((await text(p, ".top-avatar")).trim(), "ML");
  });

  // ---------------- Phones ----------------
  await T("phone width: no screen scrolls sideways and key buttons stay reachable", async (p) => {
    await p.setViewportSize({ width: 390, height: 844 });
    await signIn(p);
    for (const v of ["overview", "requests", "appointments", "concerns", "documents", "profile"]) {
      await view(p, v);
      const widths = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, view: window.innerWidth }));
      ok(widths.page <= widths.view + 1, `${v} is ${widths.page}px wide on a ${widths.view}px screen`);
    }
    await view(p, "requests"); await p.waitForSelector("#requestList .table-row");
    // Measured inside the page in one step: the list can re-render while data is still loading.
    const box = await p.evaluate(() => { const r = document.querySelector("#requestList .row-more").getBoundingClientRect(); return { right: r.right, width: r.width }; });
    ok(box.right <= 390 && box.width >= 28, "details button must be on screen and tappable: " + JSON.stringify(box));
    ok(await p.isVisible("#requestList .pill"), "status must be visible on a phone");
  });

  // ---------------- Screenshots ----------------
  const shots = path.join(__dirname, "screenshots"); fs.mkdirSync(shots, { recursive: true });
  for (const [label, w, h] of [["desktop", 1280, 900], ["mobile", 390, 844]]) {
    const p = await newPage(browser, base, { viewport: { width: w, height: h } });
    await patchDbSafe(p);
    await signIn(p);
    for (const v of ["overview", "requests", "appointments", "concerns", "documents", "profile"]) {
      await view(p, v); await p.waitForTimeout(250);
      await p.screenshot({ path: path.join(shots, `r4-${v}-${label}.png`), fullPage: true });
    }
    await p.click("#notificationBtn"); await p.screenshot({ path: path.join(shots, `r4-notifications-${label}.png`) });
    await p.context().close();
  }
  async function patchDbSafe(p) { await p.go("/login.html"); }

  await browser.close(); server.close();
  process.exit(report(results) ? 1 : 0);
})();
