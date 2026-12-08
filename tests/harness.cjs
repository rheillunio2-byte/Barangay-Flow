// Shared setup for the browser test suites: static server, fake Supabase, seed data.
let chromium;
try { ({ chromium } = require("playwright")); }
catch (e) { ({ chromium } = require("/opt/npm-tools/node_modules/playwright")); }
const http = require("http"), fs = require("fs"), path = require("path");

const ROOT = path.join(__dirname, "..", "BarangayFlow");
const MOCK = fs.readFileSync(path.join(ROOT, "demo", "demo-supabase.js"), "utf8");
const FAKE_CONFIG = 'window.BARANGAYFLOW_CONFIG={supabaseUrl:"https://mock.supabase.co",supabaseAnonKey:"mock-anon-key",barangayName:"Test"};';
const PW = "Passw0rd1";

const weekHours = [0, 1, 2, 3, 4, 5, 6].map(d => ({
  weekday: d, is_open: d >= 1 && d <= 5, open_time: "08:00:00", close_time: "17:00:00", break_start: "12:00:00", break_end: "13:00:00"
}));

const SEED = {
  users: [
    { id: "u1", email: "res@x.test", password: PW, confirmed: true },
    { id: "u2", email: "pend@x.test", password: PW, confirmed: true },
    { id: "u3", email: "susp@x.test", password: PW, confirmed: true },
    { id: "u4", email: "sec@x.test", password: PW, confirmed: true },
    { id: "u5", email: "unconf@x.test", password: PW, confirmed: false },
    { id: "u6", email: "treas@x.test", password: PW, confirmed: true },
    { id: "u7", email: "other@x.test", password: PW, confirmed: true },
    { id: "u8", email: "unlinked@x.test", password: PW, confirmed: true },
    { id: "u9", email: "admin@x.test", password: PW, confirmed: true },
    { id: "u10", email: "off@x.test", password: PW, confirmed: true }
  ],
  profiles: [
    { id: "u1", email: "res@x.test", full_name: "Maria Santos", phone: null, role: "resident", status: "active", created_at: "2026-11-10T02:00:00.000Z" },
    { id: "u2", email: "pend@x.test", full_name: "Pedro Pending", phone: null, role: "resident", status: "pending", created_at: "2026-11-10T02:00:00.000Z" },
    { id: "u3", email: "susp@x.test", full_name: "Sam Suspended", phone: null, role: "resident", status: "suspended", created_at: "2026-11-10T02:00:00.000Z" },
    { id: "u4", email: "sec@x.test", full_name: "Ana Cruz", phone: null, role: "secretary", status: "active", created_at: "2026-11-10T02:00:00.000Z" },
    { id: "u6", email: "treas@x.test", full_name: "Tom Reyes", phone: null, role: "treasurer", status: "active", created_at: "2026-11-10T02:00:00.000Z" },
    { id: "u7", email: "other@x.test", full_name: "Olivia Other", phone: null, role: "resident", status: "active", created_at: "2026-11-10T02:00:00.000Z" },
    { id: "u8", email: "unlinked@x.test", full_name: "Uma Unlinked", phone: null, role: "resident", status: "active", created_at: "2026-11-10T02:00:00.000Z" },
    { id: "u9", email: "admin@x.test", full_name: "Ada Admin", phone: null, role: "admin", status: "active", created_at: "2026-11-10T02:00:00.000Z" },
    { id: "u10", email: "off@x.test", full_name: "Omar Official", phone: null, role: "official", status: "active", created_at: "2026-11-10T02:00:00.000Z" }
  ],
  residents: [
    { id: "r1", profile_id: "u1", first_name: "Maria", middle_name: "Lopez", last_name: "Santos", suffix: null, birthdate: "1995-07-21", sex: "female", civil_status: "single", contact_number: null, occupation: "Teacher", residency_since: null, status: "active", household_id: null, is_household_head: false, purok: "Purok 3", street_address: "12 Mabini St" },
    { id: "r7", profile_id: "u7", first_name: "Olivia", middle_name: null, last_name: "Other", suffix: null, birthdate: "1992-03-14", sex: "female", civil_status: "single", contact_number: null, occupation: null, residency_since: null, status: "active", household_id: null, is_household_head: false, purok: "Purok 1", street_address: "5 Rizal Ave" },
    { id: "r2", profile_id: null, first_name: "Pedro", middle_name: null, last_name: "Pending", suffix: null, birthdate: "1990-05-05", sex: "male", civil_status: "married", contact_number: "09170000001", occupation: "Driver", residency_since: null, status: "active", household_id: null, is_household_head: false, purok: "Purok 2", street_address: "8 Luna St" },
    { id: "r3", profile_id: null, first_name: "Lita", middle_name: "Cruz", last_name: "Reyes", suffix: null, birthdate: "1985-11-30", sex: "female", civil_status: "widowed", contact_number: null, occupation: null, residency_since: null, status: "active", household_id: null, is_household_head: false, purok: "Purok 2", street_address: "9 Luna St" }
  ],
  document_types: [
    { id: "dt1", code: "barangay_clearance", name: "Barangay Clearance", description: "For employment and local transactions.", fee: 50, processing_days: 2, is_active: true, template_body: "TO WHOM IT MAY CONCERN:\n\nThis certifies that {{full_name}} of {{address}} has no pending record. Purpose: {{purpose}}.\n\nIssued {{date_issued}}. Ref {{reference_no}} at {{barangay_name}}." },
    { id: "dt2", code: "certificate_of_indigency", name: "Certificate of Indigency", description: "For qualified residents.", fee: 0, processing_days: 3, is_active: true },
    { id: "dt3", code: "old_cert", name: "Retired Certificate", description: "", fee: 10, processing_days: 1, is_active: false }
  ],
  document_requests: [
    { id: "req0", reference_no: "BF-2026-0001", resident_id: "r1", requested_by: "u1", document_type_id: "dt1", purpose: "Job application", pickup_preference: "pickup",
      fee_amount: 50, status: "approved", staff_remarks: "Approved. Bring a valid ID when you pick it up.", created_at: "2026-11-20T02:00:00.000Z", released_at: null },
    { id: "reqO", reference_no: "BF-2026-0900", resident_id: "r7", requested_by: "u7", document_type_id: "dt1", purpose: "Someone else's request", pickup_preference: "pickup",
      fee_amount: 50, status: "submitted", staff_remarks: null, created_at: "2026-11-21T02:00:00.000Z", released_at: null }
  ],
  request_status_history: [
    { id: "h1", request_id: "req0", from_status: null, to_status: "submitted", remarks: null, created_at: "2026-11-20T02:00:00.000Z" },
    { id: "h2", request_id: "req0", from_status: "submitted", to_status: "under_review", remarks: null, created_at: "2026-11-20T05:00:00.000Z" },
    { id: "h3", request_id: "req0", from_status: "under_review", to_status: "approved", remarks: "Approved. Bring a valid ID when you pick it up.", created_at: "2026-11-21T03:00:00.000Z" },
    { id: "hO", request_id: "reqO", from_status: null, to_status: "submitted", remarks: null, created_at: "2026-11-21T02:00:00.000Z" }
  ],
  concerns: [
    { id: "conO", reference_no: "CN-2026-0900", submitted_by: "u7", category: "noise", location: "Purok 1", description: "Someone else's confidential concern", status: "submitted", resolution_notes: null, resolved_at: null, created_at: "2026-11-22T02:00:00.000Z" }
  ],
  concern_updates: [], attachments: [], uploads: [], households: [], payments: [], audit_log: [],
  announcements: [
    { id: "a1", title: "Clean-up drive this Monday", body: "Join your neighbors.\nAssembly starts at 7:00 AM.", category: "event", status: "published", publish_at: "2026-11-25T02:00:00.000Z", created_at: "2026-11-25T02:00:00.000Z" },
    { id: "a2", title: "Secret draft", body: "Should never be visible", category: "general", status: "draft", publish_at: null, created_at: "2026-11-26T02:00:00.000Z" }
  ],
  notifications: [
    { id: "n1", user_id: "u1", title: "Request update: Barangay Clearance", body: "Request BF-2026-0001 is now approved.", link_view: "requests", is_read: false, created_at: "2026-11-21T03:00:00.000Z" },
    { id: "nO", user_id: "u7", title: "Someone else's notification", body: "", link_view: "overview", is_read: false, created_at: "2026-11-21T03:00:00.000Z" }
  ],
  appointment_services: [
    { id: "s1", name: "Document release / pickup", is_active: true },
    { id: "s2", name: "Barangay clearance inquiry", is_active: true }
  ],
  appointment_settings: [{ id: true, slot_minutes: 30, max_per_slot: 1, max_advance_days: 30, min_notice_hours: 2, max_active_per_user: 3 }],
  office_hours: weekHours, office_closures: [], appointments: [],
  counters: { req: 1 }, signups: [], resets: [], failTable: null, failUpload: false, failAttachmentRow: false
};

// A PNG, a PDF and a fake "image" that is really a Windows program (starts with "MZ")
const FILES = {
  png: { name: "photo.png", mimeType: "image/png", buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(200)]) },
  pdf: { name: "proof.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(200)]) },
  exe: { name: "virus.png", mimeType: "image/png", buffer: Buffer.concat([Buffer.from([0x4D, 0x5A, 0x90, 0x00]), Buffer.alloc(200)]) }
};

// The test server sends the SAME security headers as vercel.json (including the Content-Security-Policy),
// and any browser report of a policy violation fails the test.
const DEPLOY_HEADERS = (() => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf8"));
  const rule = config.headers.find(r => r.source === "/(.*)");
  return Object.fromEntries(rule.headers.map(x => [x.key, x.value]));
})();

const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png" };
function startServer() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    const file = path.join(ROOT, p === "/" ? "index.html" : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", ...DEPLOY_HEADERS });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, () => resolve({ server, base: "http://localhost:" + server.address().port })));
}

async function newPage(browser, base, { fakeConfig = true, seed = SEED, viewport = { width: 1280, height: 800 } } = {}) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript((s) => { if (!localStorage.getItem("mock_db")) localStorage.setItem("mock_db", JSON.stringify(s)); }, seed);
  await context.route("**/cdn.jsdelivr.net/**", r => r.fulfill({ contentType: "application/javascript", body: MOCK }));
  await context.route("**/fonts.googleapis.com/**", r => r.fulfill({ contentType: "text/css", body: "" }));
  await context.route("**/fonts.gstatic.com/**", r => r.abort());
  await context.route("https://mock.supabase.co/**", r => r.fulfill({ contentType: "text/plain", body: "signed file" }));
  if (fakeConfig) await context.route("**/js/config.js", r => r.fulfill({ contentType: "application/javascript", body: FAKE_CONFIG }));
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { const t = m.text(); if (/Content Security Policy|violates the following/i.test(t)) page.errors.push("CSP violation: " + t.slice(0, 240)); });
  page.base = base;
  page.go = (p) => page.goto(base + p);
  return page;
}

async function login(page, email, password = PW, keep = false) {
  await page.go("/login.html");
  await page.fill("#email", email);
  await page.fill("#password", password);
  if (keep) await page.check("#keep");
  await page.click("#submitBtn");
}

const dbOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("mock_db")));
// Change the fake database from a test. fn runs inside the page: (db, arg) => { ... }
const patchDb = (page, fn, arg) => page.evaluate(({ src, arg }) => {
  const db = JSON.parse(localStorage.getItem("mock_db"));
  eval("(" + src + ")")(db, arg);
  localStorage.setItem("mock_db", JSON.stringify(db));
}, { src: fn.toString(), arg });

const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg || "expected"}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); };
const ok = (c, msg) => { if (!c) throw new Error(msg || "assertion failed"); };
const contains = (a, b, msg) => ok(String(a).includes(b), `${msg || "text"}: ${JSON.stringify(a)} should contain ${JSON.stringify(b)}`);

function makeRunner(browser, base, results) {
  return async function T(name, fn, opts) {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) return;     // run one test: ONLY="office schedule" node tests/...
    const page = await newPage(browser, base, opts);
    try { await fn(page); ok(page.errors.length === 0, "page errors: " + page.errors.join("; ")); results.push([true, name]); }
    catch (e) { results.push([false, name + "  ->  " + e.message]); }
    finally { await page.context().close(); }
  };
}

function report(results) {
  let failed = 0;
  for (const [pass, name] of results) { console.log((pass ? "PASS  " : "FAIL  ") + name); if (!pass) failed++; }
  console.log(`\n${results.length - failed}/${results.length} passed`);
  return failed;
}

module.exports = { chromium, startServer, newPage, login, dbOf, patchDb, eq, ok, contains, makeRunner, report, SEED, FILES, PW };
