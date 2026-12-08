// Static checks: scan the code and the SQL for the security rules this project claims.
// No dependencies, nothing is executed. Run:  node tests/static-checks.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = path.join(root, "BarangayFlow");
const read = (p) => fs.readFileSync(p, "utf8");
const walk = (dir, ext) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(path.join(dir, e.name), ext) : (ext.some(x => e.name.endsWith(x)) ? [path.join(dir, e.name)] : []));
const rel = (p) => path.relative(root, p);

const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
const stripSql = (s) => s.replace(/--[^\n]*/g, "");

const jsFiles = walk(path.join(app, "js"), [".js"]);
const demoFiles = walk(path.join(app, "demo"), [".js"]);
const codeFiles = [...jsFiles, ...demoFiles];        // everything that runs in the browser
const htmlFiles = walk(app, [".html"]);
const cssFiles = walk(app, [".css"]);
const sqlFiles = walk(path.join(root, "supabase", "migrations"), [".sql"]).sort();
const allSql = sqlFiles.map(f => stripSql(read(f))).join("\n");

const results = [];
const check = (name, problems) => results.push({ name, problems });
const grep = (files, regex, strip = (s) => s) => files.flatMap(f => {
  const out = []; strip(read(f)).split("\n").forEach((line, i) => { if (regex.test(line)) out.push(`${rel(f)}:${i + 1}: ${line.trim().slice(0, 90)}`); }); return out;
});

// ---------------- Front-end code ----------------
check("no code that turns text into HTML or code (innerHTML, outerHTML, insertAdjacentHTML, document.write, eval, new Function)",
  grep(codeFiles, /\b(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write\(|\beval\(|new Function\(/, stripJs));
check("no string timers (setTimeout/setInterval with text)", grep(codeFiles, /set(Timeout|Interval)\(\s*["'`]/, stripJs));
check("browser storage is used only by the sign-in client and the demo switch", grep(jsFiles.filter(f => !/(supabaseClient|demo)\.js$/.test(f)), /\b(localStorage|sessionStorage)\b/, stripJs));
check("every window.open uses noopener", grep(jsFiles, /window\.open\((?!.*noopener)/, stripJs));
check("no console output left in the app", grep(codeFiles, /\bconsole\.(log|debug|info|warn|error)\(/, stripJs));
check("the service_role key is never mentioned in front-end code",
  grep([...codeFiles, ...htmlFiles, ...cssFiles], /service[_-]?role|SERVICE_ROLE/i, (s) => stripJs(s)));
check("no private keys or tokens anywhere in the project (JWT-like strings, sb_secret, private key blocks)",
  grep([...codeFiles, ...htmlFiles, ...sqlFiles, path.join(root, "vercel.json")], /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|sb_secret_|BEGIN (RSA |EC )?PRIVATE KEY/));
{
  const cfg = read(path.join(app, "js", "config.js"));
  const filled = /supabaseUrl:\s*"[^"]+"|supabaseAnonKey:\s*"[^"]+"/.test(cfg);
  check("config.js is shipped with empty Supabase settings (the owner fills them in)", filled ? ["config.js already contains a URL or key"] : []);
}

// ---------------- Demo mode ----------------
{
  const client = read(path.join(app, "js", "supabaseClient.js"));
  const usesBackend = [...codeFiles, ...htmlFiles].filter(f => /demo-supabase/.test(read(f)) && !f.endsWith("supabaseClient.js") && !f.endsWith(path.join("demo", "demo-supabase.js"))).map(f => rel(f));
  check("only the Supabase client may load the demo backend (never a page directly)", usesBackend.map(f => "references the demo backend: " + f));
  const gate = /if \(realConfigured\) \{\s*if \(isDemoFlagSet\(\)\) clearDemoData\(\);\s*\} else \{\s*demoOn = isDemoFlagSet\(\);\s*\}/.test(client);
  check("demo mode is switched on only when no real database is configured (and wiped when one is)", gate ? [] : ["the demo gate in supabaseClient.js was changed"]);
  check("the demo is always labelled: the badge is shown whenever demo mode is on", /if \(isDemo\) showDemoBadge\(\);/.test(client) ? [] : ["showDemoBadge is not called for demo mode"]);
}

// ---------------- Pages and the deployment policy ----------------
check("pages have no inline scripts and no inline event handlers (the policy forbids them)", [
  ...htmlFiles.flatMap(f => (read(f).match(/<script(?![^>]*\bsrc=)[^>]*>/g) || []).map(m => `${rel(f)}: inline script ${m}`)),
  ...grep(htmlFiles, /\son[a-z]+\s*=\s*["']/i)
]);
check("external scripts come only from jsDelivr and are pinned to an exact version", htmlFiles.flatMap(f =>
  [...read(f).matchAll(/<script[^>]*\bsrc="(https?:[^"]+)"/g)].filter(m => !/^https:\/\/cdn\.jsdelivr\.net\/npm\/(@[^@/]+\/)?[^@/]+@\d+\.\d+\.\d+\//.test(m[1])).map(m => `${rel(f)}: ${m[1]}`)));
{
  const allowed = new Set(["fonts.googleapis.com", "fonts.gstatic.com", "cdn.jsdelivr.net", "www.w3.org", "demo.invalid"]);   // demo.invalid: a placeholder that cannot resolve
  const problems = [];
  [...htmlFiles, ...cssFiles].forEach(f => [...read(f).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].forEach(m => { if (!allowed.has(m[1])) problems.push(`${rel(f)}: ${m[0]}`); }));
  codeFiles.forEach(f => [...stripJs(read(f)).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].forEach(m => { if (!allowed.has(m[1])) problems.push(`${rel(f)}: ${m[0]}`); }));
  check("the app only contacts hosts its Content-Security-Policy allows", problems);
}
{
  const cfg = JSON.parse(read(path.join(root, "vercel.json")));
  const headers = Object.fromEntries(cfg.headers.find(h => h.source === "/(.*)").headers.map(h => [h.key.toLowerCase(), h.value]));
  const csp = headers["content-security-policy"] || "";
  const need = ["default-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"];
  const problems = need.filter(n => !csp.includes(n)).map(n => "CSP is missing: " + n);
  if (/script-src[^;]*'unsafe-(inline|eval)'/.test(csp)) problems.push("script-src allows unsafe-inline or unsafe-eval");
  if (/(^|;)\s*default-src[^;]*\*/.test(csp)) problems.push("default-src contains a wildcard");
  ["x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy"].forEach(h => { if (!headers[h]) problems.push("missing header " + h); });
  check("vercel.json sends the security headers and a strict Content-Security-Policy", problems);
}
check("every page has a language, a viewport and robots=noindex", htmlFiles.flatMap(f => {
  const h = read(f), p = [];
  if (!/<html[^>]*\blang=/.test(h)) p.push("no lang"); if (!/name="viewport"/.test(h)) p.push("no viewport"); if (!/name="robots"[^>]*noindex/.test(h)) p.push("no noindex");
  return p.map(x => `${rel(f)}: ${x}`);
}));
check(".gitignore keeps environment files out of the repository", /(^|\n)\.env/.test(read(path.join(root, ".gitignore"))) ? [] : [".env is not ignored"]);

// ---------------- Database ----------------
{
  const tables = [...allSql.matchAll(/create table public\.(\w+)/g)].map(m => m[1]);
  const rls = new Set([...allSql.matchAll(/alter table public\.(\w+)\s+enable row level security/g)].map(m => m[1]));
  check(`row level security is enabled on all ${tables.length} tables`, tables.filter(t => !rls.has(t)).map(t => "no RLS: " + t));
  const policyTables = new Set([...allSql.matchAll(/create policy \w+ on public\.(\w+)/g)].map(m => m[1]));
  check("every table has at least one policy (otherwise nobody could use it)", tables.filter(t => !policyTables.has(t)).map(t => "no policy: " + t));
}
{
  const fns = [...allSql.matchAll(/create (?:or replace )?function public\.(\w+)\([^)]*\)[\s\S]*?\$\$[\s\S]*?\$\$/g)];
  check("every security definer function pins its search_path (prevents hijacking)",
    fns.filter(m => /security definer/i.test(m[0]) && !/set search_path/i.test(m[0])).map(m => "no search_path: " + m[1]));
}
{
  const grants = [...allSql.matchAll(/grant\s+(?:execute|all|usage)[^;]*?\bto\s+([^;]+);/gi)].map(m => m[0]);
  check("nothing is ever granted to anon or public", grants.filter(g => /\bto\s+[^;]*\b(anon|public)\b/i.test(g) && !/revoke/i.test(g)).map(g => g.slice(0, 100)));
  const internal = /^(guard_|after_|prepare_|validate_|assign_reference_no|handle_new_user|sync_profile_email|set_updated_at|notify_user|write_audit)/;
  const exposed = [...allSql.matchAll(/grant\s+execute\s+on\s+function\s+public\.(\w+)/gi)].map(m => m[1]);
  check("trigger and internal functions are never callable from the browser", exposed.filter(n => internal.test(n)).map(n => "exposed: " + n));
  const expected = ["current_app_role", "has_any_role", "my_resident_id", "verify_resident_account", "search_residents_basic", "find_request_for_payment", "get_available_slots", "log_client_event", "request_payment_status", "report_summary"];
  check("exactly the intended functions are callable by signed-in users",
    [...expected.filter(n => !exposed.includes(n)).map(n => "not granted: " + n), ...exposed.filter(n => !expected.includes(n)).map(n => "unexpected grant: " + n)]);
  const later = sqlFiles.filter(f => /000[5-9]/.test(f)).map(f => stripSql(read(f))).join("\n");
  const created = [...later.matchAll(/create function public\.(\w+)/g)].map(m => m[1]);
  check("functions added after the privilege reset revoke public and anon access",
    created.filter(n => !new RegExp(`revoke execute on function public\\.${n}\\([^)]*\\) from public, anon`, "i").test(later)).map(n => "no revoke: " + n));
}
{
  const policies = [...allSql.matchAll(/create policy (\w+) on public\.(\w+) for (\w+) to (\w+)/g)];
  check("every policy applies to signed-in users only", policies.filter(m => m[4] !== "authenticated").map(m => `${m[1]} is for ${m[4]}`));
  const noDelete = ["payments", "audit_log", "request_status_history", "notifications", "appointments", "document_requests", "concerns"];
  check("records that must never be deleted have no delete policy", policies.filter(m => m[3] === "delete" && noDelete.includes(m[2])).map(m => m[1]));
  const appendOnly = ["audit_log", "request_status_history"];
  check("the audit trail and status history cannot be written by users", policies.filter(m => appendOnly.includes(m[2]) && m[3] !== "select").map(m => m[1]));
}
check("migrations never delete or drop data", grep(sqlFiles, /\b(drop\s+(table|column|schema)|truncate|delete\s+from)\b/i, stripSql));
check("no table stores government ID numbers, card data or passwords",
  grep(sqlFiles, /\b(card_?number|cvv|cvc|password|passport|philsys|sss_?no|tin_?no|ssn)\b/i, stripSql));
{
  const bucket = allSql.match(/insert into storage\.buckets[\s\S]*?on conflict/i);
  check("the upload bucket is private, size-limited and type-restricted",
    bucket && /'private-uploads',\s*'private-uploads',\s*false,\s*5242880,\s*array\['image\/jpeg','image\/png','application\/pdf'\]/.test(bucket[0]) ? [] : ["bucket settings differ from the documented ones"]);
}

// ---------------- Documentation ----------------
{
  const mdFiles = [path.join(root, "README.md"), path.join(root, "CONTRIBUTING.md"), path.join(root, "CHANGELOG.md"), ...walk(path.join(root, "docs"), [".md"])];
  const slug = (h) => h.toLowerCase().replace(/[^a-z0-9 -]/g, "").trim().replace(/ /g, "-");
  const anchorsOf = (file) => new Set([...read(file).matchAll(/^#{1,6}\s+(.+)$/gm)].map(m => slug(m[1])));
  const problems = [];
  mdFiles.forEach(f => [...read(f).matchAll(/!?\[[^\]]*\]\(([^)\s]+)\)/g)].forEach(m => {
    const target = m[1]; if (/^(https?:|mailto:)/.test(target)) return;
    const [file, anchor] = target.split("#");
    const resolved = file ? path.resolve(path.dirname(f), file) : f;
    if (!fs.existsSync(resolved)) { problems.push(`${rel(f)}: broken link ${target}`); return; }
    if (anchor && resolved.endsWith(".md") && !anchorsOf(resolved).has(anchor)) problems.push(`${rel(f)}: no heading for #${anchor} in ${rel(resolved)}`);
  }));
  check("every link and image in the documentation resolves (including section anchors)", problems);

  const readme = read(path.join(root, "README.md"));
  const tables = [...allSql.matchAll(/create table public\.(\w+)/g)].length;
  const grantedFns = new Set([...allSql.matchAll(/grant\s+execute\s+on\s+function\s+public\.(\w+)/gi)].map(m => m[1])).size;
  const migrations = sqlFiles.length;
  const claims = [[`${tables} tables`, "tables"], [`Ten database functions`, "functions"]];
  const mismatches = [];
  if (!readme.includes(`${tables} tables`)) mismatches.push(`README should say "${tables} tables"`);
  if (grantedFns !== 10 || !readme.includes("Ten database functions")) mismatches.push(`README says ten callable functions; the SQL grants ${grantedFns}`);
  if (!readme.includes(`0001-0${String(migrations).padStart(3, "0").slice(1)}`) && !readme.includes(`0001-000${migrations}`)) mismatches.push(`README should mention migrations 0001-000${migrations}`);
  const sev = ["README.md", "docs/SETUP.md"].filter(f => !read(path.join(root, f)).includes("0007_reports.sql") && f === "docs/SETUP.md");
  mismatches.push(...sev.map(f => f + " does not list the latest migration"));
  check("the numbers stated in the README match the code (tables, callable functions, migrations)", mismatches);
  check("the project status section says the database is not yet verified (an honest README)", /not (yet )?verified against a live Supabase project/i.test(readme) ? [] : ["README no longer states the verification gap"]);
}

// ---------------- Report ----------------
let failed = 0;
results.forEach(r => { console.log((r.problems.length ? "FAIL  " : "PASS  ") + r.name); r.problems.slice(0, 8).forEach(p => console.log("        " + p)); if (r.problems.length) failed++; });
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
