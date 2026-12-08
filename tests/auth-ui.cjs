// Browser tests for the sign-in flow, run against BarangayFlow/demo/demo-supabase.js.
// Needs Playwright:  npm install --no-save playwright && npx playwright install chromium
// Run:               node tests/auth-ui.cjs
const { chromium, startServer, newPage, login, dbOf, eq, ok, contains, makeRunner, report, PW } = require("./harness.cjs");

(async () => {
  const { server, base } = await startServer();
  const browser = await chromium.launch();
  const results = [];
  const T = makeRunner(browser, base, results);

  await T("config empty: login shows setup message and disables form", async (p) => {
    await p.go("/login.html");
    contains(await p.textContent("#alert"), "not connected to a database");
    ok(await p.isDisabled("#submitBtn"), "submit should be disabled");
  }, { fakeConfig: false });

  await T("login: empty fields show errors and do not navigate", async (p) => {
    await p.go("/login.html"); await p.click("#submitBtn");
    contains(await p.textContent("#email-error"), "Enter your email");
    contains(await p.textContent("#password-error"), "Enter your password");
    ok(p.url().endsWith("/login.html"), "should stay on login");
  });

  await T("login: wrong password and unknown email give the SAME message", async (p) => {
    await login(p, "res@x.test", "WrongPass1");
    await p.waitForSelector("#alert:not([hidden])");
    const wrong = await p.textContent("#alert");
    await p.fill("#email", "nobody@x.test"); await p.fill("#password", "Whatever1"); await p.click("#submitBtn");
    await p.waitForFunction(() => document.getElementById("submitBtn").textContent === "Sign in");
    const unknown = await p.textContent("#alert");
    eq(wrong, "Incorrect email or password."); eq(unknown, wrong, "messages must match");
    eq(await p.inputValue("#password"), "", "password cleared after failure");
  });

  await T("login: unconfirmed email gets a clear message", async (p) => {
    await login(p, "unconf@x.test");
    await p.waitForSelector("#alert:not([hidden])");
    contains(await p.textContent("#alert"), "confirm your email");
  });

  await T("login: resident -> index.html with real name, no old hardcoded names", async (p) => {
    await login(p, "res@x.test");
    await p.waitForURL("**/index.html");
    await p.waitForSelector("body:not(.guarding)");
    eq(await p.textContent("#welcomeName"), "Maria.");
    eq(await p.textContent("#profileName"), "Maria Santos");
    eq((await p.textContent(".top-avatar")).trim(), "MS");
    const body = await p.textContent("body");
    ok(!body.includes("R. Lunio") && !body.includes("Rheil"), "old hardcoded identity still present");
    ok(!/Community insights|DEMO ADMIN/.test(body), "demo admin view must not be in the resident app");
  });

  await T("session persists across refresh; sign out ends it and protects the page", async (p) => {
    await login(p, "res@x.test");
    await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    await p.reload(); await p.waitForSelector("body:not(.guarding)");
    ok(p.url().endsWith("/index.html"), "still on index after refresh");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await p.go("/index.html"); await p.waitForURL("**/login.html");
  });

  await T("signed-out visitors are redirected from index.html and staff.html", async (p) => {
    await p.go("/index.html"); await p.waitForURL("**/login.html");
    await p.go("/staff.html"); await p.waitForURL("**/login.html");
  });

  await T("page content stays hidden until the check passes", async (p) => {
    await p.go("/login.html");
    await p.evaluate(() => localStorage.setItem("mock_db", localStorage.getItem("mock_db")));
    await p.go("/index.html");
    const hidden = await p.evaluate(() => getComputedStyle(document.body).visibility);
    ok(hidden === "hidden" || p.url().includes("login.html"), "body visible before guard finished");
  });

  await T("roles: secretary -> staff.html; staff cannot open resident app; resident cannot open staff page", async (p) => {
    await login(p, "sec@x.test"); await p.waitForURL("**/staff.html"); await p.waitForSelector("body:not(.guarding)");
    contains(await p.textContent("#profileName"), "Ana Cruz"); contains(await p.textContent("#profileRole"), "Barangay Secretary");
    await p.go("/index.html"); await p.waitForURL("**/staff.html");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test"); await p.waitForURL("**/index.html");
    await p.go("/staff.html"); await p.waitForURL("**/index.html");
  });

  await T("roles: treasurer lands on staff page", async (p) => {
    await login(p, "treas@x.test"); await p.waitForURL("**/staff.html");
    await p.waitForSelector("body:not(.guarding)");
    contains(await p.textContent("#profileRole"), "Treasurer");
  });

  await T("pending account -> account-status, cannot use resident app", async (p) => {
    await login(p, "pend@x.test"); await p.waitForURL("**/account-status.html");
    await p.waitForFunction(() => document.getElementById("statusTitle").textContent.includes("Waiting"));
    await p.go("/index.html"); await p.waitForURL("**/account-status.html");
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
  });

  await T("suspended account sees suspension notice", async (p) => {
    await login(p, "susp@x.test"); await p.waitForURL("**/account-status.html");
    await p.waitForFunction(() => document.getElementById("statusTitle").textContent.includes("suspended"));
  });

  await T("already signed in: login page forwards to the right place", async (p) => {
    await login(p, "res@x.test"); await p.waitForURL("**/index.html");
    await p.go("/login.html"); await p.waitForURL("**/index.html");
  });

  await T("profile lookup failure shows an error instead of a redirect loop", async (p) => {
    await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem("mock_db")); d.failTable = "profiles"; localStorage.setItem("mock_db", JSON.stringify(d)); });
    await p.reload(); await p.waitForSelector(".fatal-error");
    contains(await p.textContent(".fatal-error"), "could not load your account");
  });

  await T("keep signed in: unchecked uses sessionStorage, checked uses localStorage", async (p) => {
    await login(p, "res@x.test", PW, false); await p.waitForURL("**/index.html");
    let where = await p.evaluate(() => ({ s: !!sessionStorage.getItem("sb-mock-auth"), l: !!localStorage.getItem("sb-mock-auth") }));
    ok(where.s && !where.l, "unchecked should use sessionStorage only: " + JSON.stringify(where));
    await p.click("#logoutBtn"); await p.waitForURL("**/login.html");
    await login(p, "res@x.test", PW, true); await p.waitForURL("**/index.html");
    where = await p.evaluate(() => ({ s: !!sessionStorage.getItem("sb-mock-auth"), l: !!localStorage.getItem("sb-mock-auth") }));
    ok(!where.s && where.l, "checked should use localStorage only: " + JSON.stringify(where));
  });

  await T("password show/hide toggle", async (p) => {
    await p.go("/login.html");
    eq(await p.getAttribute("#password", "type"), "password");
    await p.click(".pw-toggle"); eq(await p.getAttribute("#password", "type"), "text");
    eq(await p.getAttribute(".pw-toggle", "aria-pressed"), "true");
    await p.click(".pw-toggle"); eq(await p.getAttribute("#password", "type"), "password");
  });

  await T("register: validation errors block submission", async (p) => {
    await p.go("/register.html"); await p.click("#submitBtn");
    contains(await p.textContent("#fullName-error"), "full name");
    contains(await p.textContent("#email-error"), "email");
    contains(await p.textContent("#password-error"), "8 characters");
    contains(await p.textContent("#agree-error"), "confirm");
    await p.fill("#fullName", "Juan Dela Cruz"); await p.fill("#email", "juan@x.test");
    await p.fill("#password", "Passw0rd1"); await p.fill("#confirm", "Different1"); await p.check("#agree");
    await p.click("#submitBtn");
    contains(await p.textContent("#confirm-error"), "do not match");
    eq((await dbOf(p)).signups.length, 0, "nothing should be sent");
  });

  await T("register: success sends only name (no role), shows neutral message; new account is pending", async (p) => {
    await p.go("/register.html");
    await p.fill("#fullName", "  Juan   Dela Cruz "); await p.fill("#email", "juan@x.test");
    await p.fill("#password", "Passw0rd1"); await p.fill("#confirm", "Passw0rd1"); await p.check("#agree");
    await p.click("#submitBtn"); await p.waitForSelector("#doneBox:not([hidden])");
    contains(await p.textContent("#doneBox"), "If this email can be registered");
    const db = await dbOf(p);
    eq(db.signups.length, 1); eq(JSON.stringify(db.signups[0].data), JSON.stringify({ full_name: "Juan Dela Cruz" }), "only full_name is sent");
    contains(db.signups[0].redirect, "/login.html");
    const prof = db.profiles.find(x => x.email === "juan@x.test");
    eq(prof.role, "resident"); eq(prof.status, "pending");
  });

  await T("forgot password: same neutral message for known and unknown emails; bad email rejected", async (p) => {
    await p.go("/forgot-password.html"); await p.fill("#email", "not-an-email"); await p.click("#submitBtn");
    contains(await p.textContent("#email-error"), "valid email");
    await p.fill("#email", "nobody@x.test"); await p.click("#submitBtn");
    await p.waitForSelector("#alert:not([hidden])");
    const unknown = await p.textContent("#alert");
    const p2 = await newPage(browser, base); // fresh context, known email
    await p2.go("/forgot-password.html"); await p2.fill("#email", "res@x.test"); await p2.click("#submitBtn");
    await p2.waitForSelector("#alert:not([hidden])");
    eq(await p2.textContent("#alert"), unknown, "neutral message must be identical");
    const db = await dbOf(p2); contains(db.resets[0].redirectTo, "/reset-password.html");
    await p2.context().close();
  });

  await T("reset password: invalid link is explained; valid link lets user set a new password and sign in", async (p) => {
    await p.go("/reset-password.html");
    await p.waitForFunction(() => !document.getElementById("alert").hidden, null, { timeout: 6000 });
    contains(await p.textContent("#alert"), "invalid or has expired");
    ok(await p.isHidden("#resetForm"), "form must stay hidden without a valid link");

    await p.go("/login.html");   // a hash-only change would not reload the page
    await p.go("/reset-password.html#type=recovery&uid=u1");
    await p.waitForSelector("#resetForm:not([hidden])");
    await p.fill("#password", "short"); await p.fill("#confirm", "short"); await p.click("#submitBtn");
    contains(await p.textContent("#password-error"), "8 characters");
    await p.fill("#password", "NewPassw0rd9"); await p.fill("#confirm", "Mismatch9"); await p.click("#submitBtn");
    contains(await p.textContent("#confirm-error"), "do not match");
    await p.fill("#confirm", "NewPassw0rd9"); await p.click("#submitBtn");
    await p.waitForURL("**/login.html?reset=1");
    contains(await p.textContent("#alert"), "password was changed");
    eq(await p.evaluate(() => !!(sessionStorage.getItem("sb-mock-auth") || localStorage.getItem("sb-mock-auth"))), false, "must be signed out after reset");
    await p.fill("#email", "res@x.test"); await p.fill("#password", PW); await p.click("#submitBtn");
    await p.waitForSelector("#alert:not([hidden]):not(:empty)"); contains(await p.textContent("#alert"), "Incorrect");
    await p.fill("#password", "NewPassw0rd9"); await p.click("#submitBtn"); await p.waitForURL("**/index.html");
  });

  await T("idle timeout signs the user out after 30 minutes", async (p) => {
    await p.clock.install();
    await login(p, "res@x.test"); await p.clock.runFor(500);
    await p.waitForURL("**/index.html"); await p.clock.runFor(500);
    await p.waitForSelector("body:not(.guarding)");
    await p.clock.fastForward(31 * 60 * 1000);
    await p.waitForURL("**/login.html?reason=idle");
    contains(await p.textContent("#alert"), "30 minutes");
  });


  await browser.close(); server.close();
  process.exit(report(results) ? 1 : 0);
})();
