// Makes the pictures used in README.md from FICTIONAL demo data and the fake Supabase client.
// Run:  node tests/make-screenshots.cjs   (needs Playwright, see tests/package.json)
const fs = require("fs"), path = require("path");
const { chromium, startServer, newPage, login, patchDb } = require("./harness.cjs");

const out = path.join(__dirname, "..", "docs", "screenshots");
fs.mkdirSync(out, { recursive: true });
const shot = (p, name) => p.screenshot({ path: path.join(out, name + ".jpg"), type: "jpeg", quality: 80 });
const view = (p, id) => p.click(`.nav-item[data-view="${id}"]`);
const demo = (db, a) => {
  const t = a.now, day = a.day;
  db.document_requests = [["d1", "submitted", "dt2", "Scholarship"], ["d2", "approved", "dt1", "Job application"], ["d3", "released", "dt1", "Employment"]].map(([id, status, type, purpose], i) => ({ id, reference_no: "BF-2026-000" + (i + 1), resident_id: "r1", requested_by: "u1", document_type_id: type, purpose, pickup_preference: "pickup", fee_amount: type === "dt1" ? 50 : 0, status, staff_remarks: status === "approved" ? "Approved. You may pick it up at the barangay hall." : null, created_at: t, released_at: status === "released" ? t : null }));
  db.request_status_history = [];
  db.concerns = [["k1", "submitted", "noise"], ["k2", "in_progress", "sanitation"], ["k3", "resolved", "infrastructure"]].map(([id, status, category]) => ({ id, reference_no: "CN-2026-000" + id.slice(1), submitted_by: "u7", category, location: "Purok 2", description: "Sample report", status, assigned_to: null, resolution_notes: status === "resolved" ? "Fixed." : null, resolved_at: status === "resolved" ? t : null, created_at: t }));
  db.appointments = [["z1", "completed"], ["z2", "no_show"], ["z3", "confirmed"]].map(([id, status]) => ({ id, reference_no: "APPT-2026-00" + id.slice(1), booked_by: "u1", service_id: "s1", appointment_date: day, start_time: "10:00:00", end_time: "10:30:00", status, notes: null, staff_remarks: null, created_at: t }));
  db.payments = [["y1", 50, "cash", "recorded", "Barangay Clearance"], ["y2", 30, "gcash_manual", "recorded", "Certificate of Residency"], ["y3", 80, "cash", "voided", "Barangay Clearance"]].map(([id, amount, method, status, service], i) => ({ id, reference_no: "PAY-2026-000" + (i + 1), or_number: status === "recorded" ? "00123" + (45 + i) : null, request_id: null, resident_id: "r1", payer_name: i === 1 ? "Olivia Other" : "Maria Santos", service_name: service, description: service + " fee", amount, method, status, void_reason: status === "voided" ? "Entered twice" : null, paid_at: t, recorded_by: "u6" }));
};

(async () => {
  const { server, base } = await startServer();
  const browser = await chromium.launch();
  const arg = () => ({ now: new Date().toISOString(), day: new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) });

  const sampleName = 'window.BARANGAYFLOW_CONFIG={supabaseUrl:"https://mock.supabase.co",supabaseAnonKey:"mock",barangayName:"Barangay Sample (demo)"};';
  const named = async (opts) => { const page = await newPage(browser, base, opts); await page.context().route("**/js/config.js", r => r.fulfill({ contentType: "application/javascript", body: sampleName })); return page; };
  let p = await named({ viewport: { width: 1280, height: 800 } });
  await p.context().route("**/js/config.js", r => r.fulfill({ contentType: "application/javascript", body: 'window.BARANGAYFLOW_CONFIG={supabaseUrl:"",supabaseAnonKey:"",barangayName:""};' }));
  await p.go("/login.html"); await shot(p, "demo-offer");
  await p.click("#demoStart"); await p.waitForSelector("#demoAccountList .demo-account"); await shot(p, "demo-signin");
  await p.context().close();
  p = await named({ viewport: { width: 1280, height: 800 } });
  await p.go("/login.html"); await shot(p, "login");
  await patchDb(p, demo, arg());
  await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)"); await p.waitForSelector("#recentRequests .request-row");
  await p.waitForTimeout(300); await shot(p, "resident-overview");
  await view(p, "appointments"); await p.waitForFunction(() => document.getElementById("officeHoursText").textContent !== "—"); await shot(p, "resident-appointments");
  await p.context().close();

  p = await named({ viewport: { width: 390, height: 844 } });
  await p.go("/login.html"); await patchDb(p, demo, arg());
  await login(p, "res@x.test"); await p.waitForURL("**/index.html"); await p.waitForSelector("body:not(.guarding)");
  await view(p, "requests"); await p.waitForSelector("#requestList .table-row"); await p.waitForTimeout(300); await shot(p, "resident-requests-phone");
  await p.context().close();

  p = await named({ viewport: { width: 1280, height: 900 } });
  await p.go("/login.html"); await patchDb(p, demo, arg());
  await login(p, "admin@x.test"); await p.waitForURL("**/staff.html"); await p.waitForSelector("body:not(.guarding)");
  await p.waitForFunction(() => { const d = document.getElementById("dashPanels").textContent; return d.includes("Announcements") && !d.includes("Loading"); });
  await p.waitForTimeout(300); await shot(p, "staff-dashboard");
  await view(p, "s-requests"); await p.waitForSelector("#reqList tbody tr"); await p.waitForTimeout(200); await shot(p, "staff-requests");
  await p.click(".tabs button:has-text('Approved')"); await p.waitForSelector("#reqList tbody tr");
  await p.locator("#reqList tbody tr").first().getByRole("button", { name: "Open" }).click(); await p.waitForSelector("#modal.show"); await p.waitForSelector("#modalBody button:has-text('Print certificate')");
  await p.click("#modalBody button:has-text('Print certificate')"); await p.waitForSelector("#modalBody .print-sheet"); await p.waitForTimeout(200); await shot(p, "certificate-preview");
  await p.keyboard.press("Escape");
  await view(p, "s-payments"); await p.waitForSelector("#payList tbody tr"); await p.waitForTimeout(300); await shot(p, "payments");
  await view(p, "s-reports"); await p.waitForFunction(() => { const b = document.getElementById("rpBody"); return b.textContent.length > 0 && !b.textContent.includes("Calculating"); });
  await p.click('#rpTabs .filter-tab:has-text("Finance")'); await p.waitForTimeout(300); await shot(p, "reports");
  await p.context().close();

  await browser.close(); server.close();
  console.log("Screenshots written to docs/screenshots");
})();
