// Browser tests for DEMO MODE: no database configured, the Supabase library blocked (so this also proves
// the demo works offline), and the in-browser demo backend loaded by the "Try the demo" button.
// Run:  node tests/demo-ui.cjs
const fs = require("fs"), path = require("path");
const { chromium, startServer, newPage, dbOf, eq, ok, contains, makeRunner, report } = require("./harness.cjs");

const text = (p, sel) => p.textContent(sel);
const view = (p, id) => p.click(`.nav-item[data-view="${id}"]`);
const demoDb = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("bf_demo_db")));
const keys = (p) => p.evaluate(() => ({ flag: localStorage.getItem("bf_demo"), db: localStorage.getItem("bf_demo_db") !== null }));
const modalOpen = (p) => p.waitForSelector("#modal.show");
const modalGone = (p) => p.waitForFunction(() => !document.getElementById("modal").classList.contains("show"));
const logout = async (p) => { await p.click("#logoutBtn"); await p.waitForURL("**/login.html"); };

// A page with NO real configuration and NO Supabase library (the CDN is blocked).
async function offlinePage(browser, base, opts = {}) {
  const p = await newPage(browser, base, { fakeConfig: false, ...opts });
  await p.context().route("**/cdn.jsdelivr.net/**", r => r.abort());
  return p;
}
async function startDemo(p) {
  await p.go("/login.html"); await p.click("#demoStart"); await p.waitForSelector("#demoBadge"); await p.waitForSelector("#demoAccountList .demo-account");
}
async function demoLogin(p, name) {
  await p.click(`.demo-account:has-text("${name}")`);
}
async function residentHome(p) { await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)"); await p.waitForSelector("#bulletinBody > *"); await p.waitForSelector("#recentRequests > *"); }
async function staffHome(p) {
  await p.waitForURL("**/staff.html"); await p.waitForSelector("body:not(.guarding)");
  await p.waitForFunction(() => { const d = document.getElementById("dashPanels").textContent; return d.includes("Announcements") && !d.includes("Loading"); });
}
const menu = async (p) => (await p.locator("#staffNav .nav-item span").allTextContents()).join("|");

(async () => {
  const { server, base } = await startServer();
  const browser = await chromium.launch();
  const results = [];
  // makeRunner builds pages with the standard fake; these tests build their own pages instead.
  const run = async (name, fn, opts) => {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
    const p = opts && opts.configured ? await newPage(browser, base, opts) : await offlinePage(browser, base, opts);
    try { await fn(p); ok(p.errors.length === 0, "page errors: " + p.errors.join("; ")); results.push([true, name]); }
    catch (e) { results.push([false, name + "  ->  " + e.message]); }
    finally { await p.context().close(); }
  };

  await run("nothing connected: sign-in is off, the demo is offered, and nothing is faked until it is chosen", async (p) => {
    await p.go("/login.html");
    contains(await text(p, "#alert"), "not connected to a database"); ok(await p.isDisabled("#submitBtn"), "form disabled");
    ok(await p.isVisible("#demoPanel"), "demo offered"); ok(await p.isHidden("#demoAccounts"), "no demo accounts yet"); eq(await p.locator("#demoBadge").count(), 0, "no demo badge");
    contains(await text(p, "#demoPanel"), "fictional data");
    for (const page of ["register", "forgot-password"]) { await p.go(`/${page}.html`); contains(await text(p, "#alert"), "not connected"); }
    eq((await keys(p)).flag, null);
  });

  await run("Try the demo: badge on every page, six sign-in shortcuts, works with the Supabase library blocked", async (p) => {
    await startDemo(p);
    contains(await text(p, "#demoBadge"), "DEMO"); contains(await text(p, "#demoBadge"), "Fictional data");
    eq(await p.locator("#demoAccountList .demo-account").count(), 6); eq(await text(p, "#demoPassword"), "Demo1234");
    ok(await p.isEnabled("#submitBtn"), "form is on in demo"); ok(!(await text(p, "#alert")).includes("not connected"), "no setup warning");
    eq(await p.isHidden("#demoPanel"), true);
    for (const page of ["register", "forgot-password"]) { await p.go(`/${page}.html`); ok(await p.isVisible("#demoBadge"), "badge on " + page); }
    eq((await keys(p)).flag, "1");
  });

  await run("every demo account signs in through the real form and lands on the right screen", async (p) => {
    await startDemo(p);
    await demoLogin(p, "Maria Santos"); await residentHome(p);
    eq(await text(p, "#welcomeName"), "Maria."); ok(await p.isVisible("#demoBadge"), "badge in the resident app"); await logout(p);
    const staff = [["Ana Cruz", "Dashboard|Requests|Residents|Verify accounts|Concerns|Appointments|Announcements|Document services|Reports"],
      ["Tom Reyes", "Dashboard|Payments|Document fees|Reports"], ["Omar Bautista", "Dashboard|Concerns|Announcements|Reports"],
      ["Ada Villanueva", "Dashboard|Requests|Residents|Verify accounts|Concerns|Appointments|Announcements|Document services|Payments|Reports|Accounts & roles|Office schedule|Activity log"]];
    for (const [name, expected] of staff) { await demoLogin(p, name); await staffHome(p); eq(await menu(p), expected, name); ok(await p.isVisible("#demoBadge")); await logout(p); }
    await demoLogin(p, "Pedro Ramos"); await p.waitForURL("**/account-status.html");
    await p.waitForFunction(() => document.getElementById("statusTitle").textContent.includes("Waiting"));
  });

  await run("a wrong password still fails in the demo (the real sign-in logic is used)", async (p) => {
    await startDemo(p);
    await p.fill("#email", "maria@demo.test"); await p.fill("#password", "wrong-password1"); await p.click("#submitBtn");
    await p.waitForSelector("#alert:not([hidden])"); contains(await text(p, "#alert"), "Incorrect email or password");
    await p.fill("#email", "stranger@demo.test"); await p.fill("#password", "Demo1234"); await p.click("#submitBtn");
    await p.waitForFunction(() => document.getElementById("submitBtn").textContent === "Sign in"); contains(await text(p, "#alert"), "Incorrect email or password");
  });

  await run("the demo data is rich: the resident app and every staff screen load without a single error", async (p) => {
    await startDemo(p); await demoLogin(p, "Maria Santos"); await residentHome(p);
    ok(Number((await text(p, "#statActiveNum")).trim()) >= 2, "active requests");
    ok(await p.isVisible("#notificationDot"), "unread notifications");
    for (const v of ["overview", "requests", "appointments", "concerns", "documents", "profile"]) { await view(p, v); await p.waitForTimeout(250); }
    eq(await p.locator("#requestList .table-row").count(), 7, "Maria's requests"); ok((await p.locator("#concernList .request-row").count()) >= 4, "Maria's concerns");
    ok(!(await p.evaluate(() => document.getElementById("toastMessage").textContent)).includes("Could not"), "no load error");
    await logout(p);
    await demoLogin(p, "Ada Villanueva"); await staffHome(p);
    for (const v of ["s-requests", "s-residents", "s-verify", "s-concerns", "s-appointments", "s-announcements", "s-services", "s-payments", "s-reports", "s-users", "s-settings", "s-audit"]) {
      await view(p, v); await p.waitForTimeout(350);
      const toast = await p.evaluate(() => ({ shown: document.getElementById("toast").classList.contains("show"), text: document.getElementById("toastMessage").textContent }));
      ok(!(toast.shown && /Could not|went wrong|permission/i.test(toast.text)), `${v}: ${toast.text}`);
      ok(!(await p.locator(`#${v} .empty-state`, { hasText: /could not|went wrong|permission/i }).count()), `${v} shows an error message`);
    }
  });

  await run("demo figures are real calculations: the population report matches the data, money is exact", async (p) => {
    await startDemo(p); await demoLogin(p, "Ada Villanueva"); await staffHome(p);
    const db = await demoDb(p);
    const active = db.residents.filter(r => r.status === "active").length;
    await view(p, "s-reports"); await p.waitForFunction(() => { const b = document.getElementById("rpBody"); return b.textContent.length > 0 && !b.textContent.includes("Calculating"); });
    await p.click('#rpTabs .filter-tab:has-text("Population")'); contains(await text(p, "#rpBody"), `Active residents${active}`);
    const recorded = db.payments.filter(x => x.status === "recorded").reduce((n, x) => n + Math.round(x.amount * 100), 0);
    await p.fill("#rpFrom", new Date(Date.now() + 8 * 3600e3 - 120 * 86400e3).toISOString().slice(0, 10)); await p.waitForTimeout(400);     // a range of up to 3 years is allowed
    await p.click('#rpTabs .filter-tab:has-text("Finance")');
    contains(await text(p, "#rpBody"), "Total collected₱" + (recorded / 100).toLocaleString("en-PH", { minimumFractionDigits: 2 }));
  });

  await run("a full workflow on the demo data: request, approve, refuse release, pay, release", async (p) => {
    await startDemo(p); await demoLogin(p, "Maria Santos"); await residentHome(p);
    await view(p, "documents"); await p.waitForSelector("#serviceGrid .service-card"); await p.selectOption("#documentType", "dt1"); await p.fill("#documentPurpose", "Demo walk-through");
    await p.check("#documentConsent"); await p.click("#documentSubmit"); await p.waitForSelector("#requests.active");
    const year = new Date(Date.now() + 8 * 3600e3).getUTCFullYear();
    contains(await text(p, "#toastMessage"), `BF-${year}-0014`); await logout(p);
    await demoLogin(p, "Ana Cruz"); await staffHome(p); await view(p, "s-requests"); await p.waitForSelector("#reqList tbody tr");
    await p.locator("#reqList tbody tr", { hasText: `BF-${year}-0014` }).getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Approve')"); await modalGone(p);
    await p.click(".tabs button:has-text('Approved')"); await p.locator("#reqList tbody tr", { hasText: `BF-${year}-0014` }).getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Mark as released')"); await p.click("#modalBody button:has-text('Yes, released')");
    await p.waitForFunction(() => !document.querySelector("#modalBody .form-error").hidden); contains(await text(p, "#modalBody .form-error"), "payment is required");
    await p.keyboard.press("Escape"); await logout(p);
    await demoLogin(p, "Tom Reyes"); await staffHome(p); await view(p, "s-payments"); await p.waitForSelector("#payList tbody tr"); await p.click("#payRecord"); await modalOpen(p);
    await p.fill("#pr-ref", `BF-${year}-0014`); await p.click("#modalBody button:has-text('Find request')"); await p.waitForSelector("#pr-found .found-card");
    await p.click("#modalBody button[type=submit]"); await p.waitForSelector("#modalTitle:has-text('Payment recorded')"); await p.click("#modalBody button:has-text('Done')"); await modalGone(p); await logout(p);
    await demoLogin(p, "Ana Cruz"); await staffHome(p); await view(p, "s-requests"); await p.click(".tabs button:has-text('Approved')");
    await p.locator("#reqList tbody tr", { hasText: `BF-${year}-0014` }).getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Print certificate')"); await p.waitForSelector("#modalBody .print-sheet"); contains(await text(p, "#modalBody .print-sheet"), "Barangay Demo (fictional)");
    await p.keyboard.press("Escape"); await p.locator("#reqList tbody tr", { hasText: `BF-${year}-0014` }).getByRole("button", { name: "Open" }).click(); await modalOpen(p);
    await p.click("#modalBody button:has-text('Mark as released')"); await p.click("#modalBody button:has-text('Yes, released')"); await modalGone(p);
    eq((await demoDb(p)).document_requests.find(r => r.reference_no === `BF-${year}-0014`).status, "released");
  });

  await run("registering in the demo is explained honestly, and the new account waits for the secretary", async (p) => {
    await startDemo(p); await p.go("/register.html");
    await p.fill("#fullName", "Liza Mendoza"); await p.fill("#email", "liza@demo.test"); await p.fill("#password", "Passw0rd1"); await p.fill("#confirm", "Passw0rd1"); await p.check("#agree"); await p.click("#submitBtn");
    await p.waitForSelector("#doneBox:not([hidden])"); contains(await text(p, "#doneBox"), "Demo: no e-mail is sent"); contains(await text(p, "#doneBox"), "ana@demo.test");
    await p.go("/login.html"); await p.fill("#email", "liza@demo.test"); await p.fill("#password", "Passw0rd1"); await p.click("#submitBtn"); await p.waitForURL("**/account-status.html");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await demoLogin(p, "Ana Cruz"); await staffHome(p); await view(p, "s-verify"); await p.waitForSelector("#verifyList tbody tr");
    contains(await text(p, "#verifyList"), "Liza Mendoza"); contains(await text(p, "#verifyList"), "Pedro Ramos");
    await p.go("/forgot-password.html"); await p.fill("#email", "liza@demo.test"); await p.click("#submitBtn"); await p.waitForSelector("#alert:not([hidden])"); contains(await text(p, "#alert"), "Demo: no e-mail is sent");
  });

  await run("verifying the waiting resident in the demo lets them in", async (p) => {
    await startDemo(p); await demoLogin(p, "Ana Cruz"); await staffHome(p); await view(p, "s-verify"); await p.waitForSelector("#verifyList tbody tr");
    await p.locator("#verifyList tbody tr", { hasText: "Pedro Ramos" }).getByRole("button", { name: "Verify…" }).click(); await modalOpen(p);
    await p.fill("#modalBody input[type=search]", "ramos"); await p.waitForFunction(() => document.querySelectorAll("#modalBody select option").length === 1);
    await p.selectOption("#modalBody select", { index: 0 }); await p.click("#modalBody button:has-text('Link and activate')"); await modalGone(p); await logout(p);
    await demoLogin(p, "Pedro Ramos"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)"); eq(await text(p, "#welcomeName"), "Pedro.");
  });

  await run("uploads work in the demo and the file link really opens", async (p) => {
    await startDemo(p); await demoLogin(p, "Maria Santos"); await residentHome(p); await view(p, "concerns");
    await p.selectOption("#concernCategory", "other"); await p.fill("#concernLocation", "Demo street"); await p.fill("#concernDescription", "A demo concern with a picture attached.");
    await p.setInputFiles("#concernFile", { name: "photo.png", mimeType: "image/png", buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(100)]) });
    await p.click("#concernSubmit"); await p.waitForFunction(() => document.getElementById("toastMessage").textContent.includes("CN-"));
    await p.locator("#concernList .request-row", { hasText: "Other concern" }).locator(".row-more").click(); await modalOpen(p); await p.waitForSelector("#modalBody .file-link");
    const [popup] = await Promise.all([p.context().waitForEvent("page"), p.click("#modalBody .file-link")]);
    ok(popup.url().startsWith("blob:") || popup.url() === "about:blank", "the file opened: " + popup.url());
  });

  await run("the demo is saved in this browser, and Reset restores the original data and signs out", async (p) => {
    await startDemo(p); await demoLogin(p, "Maria Santos"); await residentHome(p);
    await view(p, "documents"); await p.waitForSelector("#serviceGrid .service-card"); await p.selectOption("#documentType", "dt2"); await p.fill("#documentPurpose", "Persistence check");
    await p.check("#documentConsent"); await p.click("#documentSubmit"); await p.waitForSelector("#requests.active"); await p.waitForSelector("#requestList .table-row");
    eq(await p.locator("#requestList .table-row").count(), 8);
    await p.reload(); await p.waitForSelector("body:not(.guarding)"); await view(p, "requests"); await p.waitForSelector("#requestList .table-row");
    eq(await p.locator("#requestList .table-row").count(), 8, "still there after a reload");
    await p.click("#demoBadge button:has-text('Reset')"); await p.waitForURL("**/login.html"); await p.waitForSelector("#demoAccountList .demo-account");
    await demoLogin(p, "Maria Santos"); await residentHome(p); await view(p, "requests"); await p.waitForSelector("#requestList .table-row");
    eq(await p.locator("#requestList .table-row").count(), 7, "back to the original data");
  });

  await run("Exit demo removes everything and returns to the not-connected state", async (p) => {
    await startDemo(p); await demoLogin(p, "Maria Santos"); await residentHome(p);
    await p.click("#demoBadge button:has-text('Exit demo')"); await p.waitForURL("**/login.html"); await p.waitForSelector("#demoPanel:not([hidden])");
    eq(await p.locator("#demoBadge").count(), 0); contains(await text(p, "#alert"), "not connected");
    const state = await p.evaluate(() => ({ flag: localStorage.getItem("bf_demo"), db: localStorage.getItem("bf_demo_db"), session: localStorage.getItem("sb-mock-auth") || sessionStorage.getItem("sb-mock-auth") }));
    eq(state.flag, null); eq(state.db, null); eq(state.session, null, "signed out");
    await p.go("/index.html"); await p.waitForURL("**/login.html");
  });

  await run("SAFETY: on a site with real settings, demo mode cannot run and any leftover demo is wiped", async (p) => {
    await p.addInitScript(() => { localStorage.setItem("bf_demo", "1"); localStorage.setItem("bf_demo_db", "{\"leftover\":true}"); });
    await p.go("/login.html"); await p.waitForSelector("#email");
    eq(await p.locator("#demoBadge").count(), 0, "no badge"); ok(await p.isHidden("#demoPanel") && await p.isHidden("#demoAccounts"), "no demo offers");
    const state = await p.evaluate(() => ({ flag: localStorage.getItem("bf_demo"), db: localStorage.getItem("bf_demo_db") }));
    eq(state.flag, null, "flag removed"); eq(state.db, null, "demo data removed");
    await p.fill("#email", "maria@demo.test"); await p.fill("#password", "Demo1234"); await p.click("#submitBtn");
    await p.waitForSelector("#alert:not([hidden])"); contains(await text(p, "#alert"), "Incorrect email or password");     // the demo accounts do not exist on a real site
  }, { configured: true });

  await run("phone width: the demo sign-in page and the badge fit the screen", async (p) => {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.go("/login.html"); let w = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, view: innerWidth })); ok(w.page <= w.view + 1, "not-connected page " + JSON.stringify(w));
    await p.click("#demoStart"); await p.waitForSelector("#demoAccountList .demo-account");
    w = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, view: innerWidth })); ok(w.page <= w.view + 1, "demo page " + JSON.stringify(w));
    const b = await p.evaluate(() => { const r = document.getElementById("demoBadge").getBoundingClientRect(); return { left: r.left, right: r.right, vw: innerWidth }; });
    ok(b.left >= 0 && b.right <= b.vw + 1, "badge fits " + JSON.stringify(b));
  });

  // ---- screenshots for the README ----
  const shots = path.join(__dirname, "screenshots"); fs.mkdirSync(shots, { recursive: true });
  { const p = await offlinePage(browser, base, { viewport: { width: 1280, height: 800 } });
    await p.go("/login.html"); await p.screenshot({ path: path.join(shots, "demo-offer.png") });
    await p.click("#demoStart"); await p.waitForSelector("#demoAccountList .demo-account"); await p.screenshot({ path: path.join(shots, "demo-accounts.png") });
    await p.context().close(); }

  await browser.close(); server.close();
  process.exit(report(results) ? 1 : 0);
})();
