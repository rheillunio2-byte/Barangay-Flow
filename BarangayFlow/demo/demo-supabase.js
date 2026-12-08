// =====================================================================
// Barangay-Flow DEMO BACKEND (a fake Supabase client that lives in the browser)
//
// It imitates the few Supabase calls the app makes, and the main database rules written in
// supabase/migrations, using data kept in this browser's localStorage. It exists for two reasons:
//   1. Demo mode: exploring the whole app with fictional data when no database is connected.
//   2. The automated tests, which run the real pages against this same backend.
//
// IT IS NOT A DATABASE. Nothing here is secure, shared or persistent beyond this browser, and it
// can differ from the real rules. It is only ever loaded when the person clicks "Try the demo"
// and no real Supabase project is configured (see js/supabaseClient.js).
// =====================================================================
(function () {
  const KEY = "sb-mock-auth";
  const DB_KEY = window.__BF_DB_KEY__ || "mock_db";             // demo mode uses its own key
  const read = () => JSON.parse(localStorage.getItem(DB_KEY));
  const write = (d) => localStorage.setItem(DB_KEY, JSON.stringify(d));
  const files = window.__bfFiles = window.__bfFiles || new Map();   // uploaded files, kept only while the page is open
  const wait = () => new Promise(r => setTimeout(r, 30));


  // ---------- In-memory tables with server rules imitated ----------
  // This is a FAKE. It mirrors the rules written in supabase/migrations so the pages can be
  // exercised in a browser. It does not prove the real database behaves the same way.
  const PHONE = /^(\+63|0)9[0-9]{9}$/;
  const dbErr = (message, code) => ({ message, code });
  const rule = (message) => dbErr(message, "P0001");
  const denied = () => dbErr("new row violates row-level security policy", "42501");
  const nowIso = () => new Date().toISOString();
  const nextNo = (db, key, prefix) => { db.counters[key] = (db.counters[key] || 0) + 1; return prefix + "-" + (window.__BF_YEAR__ || 2026) + "-" + String(db.counters[key]).padStart(4, "0"); };
  const dow = (dateStr) => new Date(dateStr + "T00:00:00Z").getUTCDay();
  const mins = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const hhmmss = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0") + ":00";
  const FRONT = ["admin", "secretary"];
  const CONCERN_STAFF = ["admin", "secretary", "official"];
  const roleOf = (db, uid) => { const p = db.profiles.find(x => x.id === uid); return p && p.status === "active" ? p.role : null; };
  const notify = (db, user, title, body, view) => db.notifications.push({ id: "n" + Math.random(), user_id: user, title, body, link_view: view, is_read: false, created_at: nowIso() });
  const audit = (db, uid, action, table, record, details) => db.audit_log.push({ id: db.audit_log.length + 1, actor_id: uid, action, table_name: table, record_id: record, details: details || {}, created_at: nowIso() });
  const history = (db, req, from, to, remarks) => db.request_status_history.push({ id: "h" + Math.random(), request_id: req.id, from_status: from, to_status: to, remarks: remarks || null, created_at: nowIso() });

  function visible(db, table, row, uid) {
    const role = roleOf(db, uid);
    const front = FRONT.includes(role), cstaff = CONCERN_STAFF.includes(role);
    switch (table) {
      case "profiles": return row.id === uid || role === "admin" || (role === "secretary" && row.role === "resident");
      case "residents": return front || row.profile_id === uid;
      case "households": return front;
      case "document_requests": return front || row.requested_by === uid;
      case "request_status_history": return db.document_requests.some(r => r.id === row.request_id && visible(db, "document_requests", r, uid));
      case "concerns": return cstaff || row.submitted_by === uid;
      case "concern_updates": return cstaff || (!row.is_internal && db.concerns.some(c => c.id === row.concern_id && c.submitted_by === uid));
      case "attachments": return row.uploaded_by === uid || (row.concern_id && cstaff) || (row.request_id && front);
      case "appointments": return front || row.booked_by === uid;
      case "notifications": return row.user_id === uid;
      case "announcements": return CONCERN_STAFF.includes(role) || (row.status === "published" && (!row.publish_at || Date.parse(row.publish_at) <= Date.now()) && (!row.expires_at || Date.parse(row.expires_at) > Date.now()));
      case "document_types": return ["admin", "secretary", "treasurer"].includes(role) || row.is_active;
      case "audit_log": return role === "admin";
      case "payments": { const mine = db.residents.find(r => r.profile_id === uid); return ["admin", "treasurer"].includes(role) || (role === "resident" && mine && row.resident_id === mine.id); }
      default: return true;
    }
  }

  function slotsFor(db, date) {
    const s = db.appointment_settings[0];
    const h = db.office_hours.find(r => r.weekday === dow(date));
    if (!h || !h.is_open || db.office_closures.some(c => c.closure_date === date)) return [];
    const out = [];
    for (let m = mins(h.open_time); m + s.slot_minutes <= mins(h.close_time); m += s.slot_minutes) {
      const end = m + s.slot_minutes;
      if (h.break_start && m < mins(h.break_end) && end > mins(h.break_start)) continue;
      const startMs = new Date(date + "T" + hhmmss(m) + "+08:00").getTime();
      if (startMs < Date.now() + s.min_notice_hours * 3600 * 1000) continue;
      const taken = db.appointments.filter(a => a.appointment_date === date && ["pending", "confirmed"].includes(a.status) && mins(a.start_time) < end && mins(a.end_time) > m).length;
      out.push({ slot_start: hhmmss(m), slot_end: hhmmss(end), remaining: Math.max(s.max_per_slot - taken, 0) });
    }
    return out;
  }

  // Embedded tables: "alias:table!column(fields)" or "table(fields)"
  const EMBEDS = {
    "document_types": { column: "document_type_id", source: "document_types" },
    "residents": { column: "resident_id", source: "residents" },
    "appointment_services": { column: "service_id", source: "appointment_services" }
  };
  function embedsOf(cols) {
    const out = [];
    const re = /(?:(\w+):)?(\w+)(?:!(\w+))?\(([^)]*)\)/g;
    let m;
    while ((m = re.exec(cols || "")) !== null) out.push({ alias: m[1] || m[2], table: m[2], hint: m[3] });
    return out;
  }


  // ---------- report_summary: the same totals the SQL function returns ----------
  function reportSummary(db, uid, a) {
    const role = roleOf(db, uid);
    if (!role || role === "resident") return { data: null, error: rule("Not authorized") };
    if (!a.p_from || !a.p_to || a.p_from > a.p_to) return { data: null, error: rule("Choose a valid date range") };
    if ((Date.parse(a.p_to) - Date.parse(a.p_from)) / 86400000 > 1100) return { data: null, error: rule("Choose a date range of 3 years or less") };
    const fromMs = Date.parse(a.p_from + "T00:00:00+08:00"), toMs = Date.parse(a.p_to + "T00:00:00+08:00") + 86400000;
    const inRange = (iso) => Boolean(iso) && Date.parse(iso) >= fromMs && Date.parse(iso) < toMs;
    const month = (iso) => new Date(Date.parse(iso) + 8 * 3600e3).toISOString().slice(0, 7);
    const purok = a.p_purok || null, typeId = a.p_document_type || null, category = a.p_concern_category || null;
    const typeName = typeId ? (db.document_types.find(t => t.id === typeId) || {}).name : null;
    const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    const tally = (list, keyFn, byLabel) => {
      const m = {}; list.forEach(x => { const k = keyFn(x); m[k] = (m[k] || 0) + 1; });
      const arr = Object.entries(m).map(([label, count]) => ({ label, count }));
      return arr.sort(byLabel ? (p, q) => cmp(p.label, q.label) : (p, q) => (q.count - p.count) || cmp(p.label, q.label));
    };
    const monthly = (list, tsFn) => { const m = {}; list.forEach(x => { const k = month(tsFn(x)); m[k] = (m[k] || 0) + 1; }); return Object.keys(m).sort().map(k => ({ month: k, count: m[k] })); };
    const out = { from: a.p_from, to: a.p_to, role, generated_at: nowIso() };

    if (["admin", "secretary", "official"].includes(role)) {
      const todayStr = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
      const ageOf = (b) => { const [y, mo, d] = b.split("-").map(Number), [ty, tm, td] = todayStr.split("-").map(Number); return ty - y - ((tm < mo || (tm === mo && td < d)) ? 1 : 0); };
      const here = db.residents.filter(r => !purok || r.purok === purok), active = here.filter(r => r.status === "active");
      out.population = {
        total: active.length, all_records: here.length, linked_accounts: active.filter(r => r.profile_id).length,
        households: db.households.filter(h => !purok || h.purok === purok).length,
        by_sex: tally(active, r => r.sex, true), by_civil_status: tally(active, r => r.civil_status, true), by_status: tally(here, r => r.status, true),
        by_age: tally(active, r => { const y = ageOf(r.birthdate); return y < 18 ? "0-17" : y < 60 ? "18-59" : "60 and over"; }, true),
        by_purok: tally(db.residents.filter(r => r.status === "active"), r => r.purok, true)
      };
      const reqs = db.document_requests.filter(r => inRange(r.created_at) && (!typeId || r.document_type_id === typeId));
      const decided = reqs.map(r => { const t = db.request_status_history.filter(h => h.request_id === r.id && ["approved", "rejected"].includes(h.to_status)).map(h => Date.parse(h.created_at)); return t.length ? (Math.min(...t) - Date.parse(r.created_at)) / 3600e3 : null; }).filter(x => x !== null);
      out.requests = {
        total: reqs.length, released: reqs.filter(r => r.status === "released").length,
        by_status: tally(reqs, r => r.status), by_type: tally(reqs, r => (db.document_types.find(t => t.id === r.document_type_id) || {}).name),
        avg_hours_to_decision: decided.length ? Math.round(decided.reduce((x, y) => x + y, 0) / decided.length * 10) / 10 : null,
        by_month: monthly(reqs, r => r.created_at),
        released_by_month: monthly(db.document_requests.filter(r => inRange(r.released_at) && (!typeId || r.document_type_id === typeId)), r => r.released_at)
      };
      const cons = db.concerns.filter(c => inRange(c.created_at) && (!category || c.category === category));
      const solved = cons.filter(c => c.resolved_at).map(c => (Date.parse(c.resolved_at) - Date.parse(c.created_at)) / 86400e3);
      out.concerns = {
        total: cons.length, resolved: cons.filter(c => c.status === "resolved").length,
        open_now: db.concerns.filter(c => ["submitted", "under_review", "in_progress"].includes(c.status) && (!category || c.category === category)).length,
        avg_days_to_resolve: solved.length ? Math.round(solved.reduce((x, y) => x + y, 0) / solved.length * 10) / 10 : null,
        by_status: tally(cons, c => c.status), by_category: tally(cons, c => c.category), by_month: monthly(cons, c => c.created_at),
        resolved_by_month: monthly(db.concerns.filter(c => inRange(c.resolved_at) && (!category || c.category === category)), c => c.resolved_at)
      };
      const apts = db.appointments.filter(x => x.appointment_date >= a.p_from && x.appointment_date <= a.p_to);
      out.appointments = {
        total: apts.length, completed: apts.filter(x => x.status === "completed").length, no_show: apts.filter(x => x.status === "no_show").length,
        by_status: tally(apts, x => x.status), by_service: tally(apts, x => (db.appointment_services.find(s => s.id === x.service_id) || {}).name),
        by_month: Object.entries(apts.reduce((m, x) => { const k = x.appointment_date.slice(0, 7); m[k] = (m[k] || 0) + 1; return m; }, {})).sort().map(([k, n]) => ({ month: k, count: n }))
      };
    }
    if (["admin", "treasurer"].includes(role)) {
      const pays = db.payments.filter(p => inRange(p.paid_at) && (!typeId || p.service_name === typeName));
      const rec = pays.filter(p => p.status === "recorded"), cents = (list) => list.reduce((n, p) => n + Math.round(Number(p.amount) * 100), 0);
      const group = (keyFn) => { const m = {}; rec.forEach(p => { const k = keyFn(p); (m[k] = m[k] || { count: 0, c: 0 }); m[k].count++; m[k].c += Math.round(Number(p.amount) * 100); });
        return Object.entries(m).map(([label, v]) => ({ label, count: v.count, total: v.c / 100 })).sort((x, y) => (y.total - x.total) || cmp(x.label, y.label)); };
      out.finance = {
        collected: cents(rec) / 100, recorded_count: rec.length, voided_count: pays.length - rec.length, voided_amount: cents(pays.filter(p => p.status === "voided")) / 100,
        by_method: group(p => p.method), by_service: group(p => p.service_name || "Other payments"),
        by_month: (() => { const g = {}; rec.forEach(p => { const k = month(p.paid_at); (g[k] = g[k] || { count: 0, c: 0 }); g[k].count++; g[k].c += Math.round(Number(p.amount) * 100); }); return Object.keys(g).sort().map(k => ({ month: k, count: g[k].count, total: g[k].c / 100 })); })()
      };
    }
    if (role === "admin") {
      const logs = db.audit_log.filter(l => inRange(l.created_at));
      out.activity = { total: logs.length, by_action: tally(logs, l => l.action), by_month: monthly(logs, l => l.created_at) };
    }
    return { data: out, error: null };
  }

  class Query {
    constructor(table, uidFn, rpcArgs) {
      this.table = table; this.uidFn = uidFn; this.rpcArgs = rpcArgs;
      this.op = "select"; this.cols = ""; this.filters = []; this.orders = []; this.lim = null; this.rng = null;
      this.payload = null; this.mode = "many"; this.returning = false; this.head = false; this.wantCount = false;
    }
    select(cols, opts) {
      if (this.op !== "select") this.returning = true;
      this.cols = cols || "";
      if (opts && opts.count) this.wantCount = true;
      if (opts && opts.head) this.head = true;
      return this;
    }
    insert(row) { this.op = "insert"; this.payload = row; return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    delete() { this.op = "delete"; return this; }
    eq(c, v) { this.filters.push(r => r[c] === v); return this; }
    gte(c, v) { this.filters.push(r => r[c] >= v); return this; }
    lt(c, v) { this.filters.push(r => r[c] < v); return this; }
    in(c, vals) { this.filters.push(r => vals.includes(r[c])); return this; }
    is(c, v) { this.filters.push(r => (r[c] === undefined ? null : r[c]) === v); return this; }
    or(expr) {
      const tests = expr.split(",").map(part => { const [col, op, ...rest] = part.split("."); const needle = rest.join(".").replace(/%/g, "").toLowerCase();
        return r => String(r[col] || "").toLowerCase().includes(needle); });
      this.filters.push(r => tests.some(t => t(r))); return this;
    }
    order(c, o) { this.orders.push([c, o && o.ascending === false ? -1 : 1]); return this; }
    limit(n) { this.lim = n; return this; }
    range(a, b) { this.rng = [a, b]; return this; }
    single() { this.mode = "single"; return this; }
    maybeSingle() { this.mode = "maybe"; return this; }
    then(resolve, reject) { return this.run().then(resolve, reject); }

    shape(rows, total) {
      if (this.mode === "many") return { data: rows, error: null, count: total };
      if (rows.length === 1) return { data: rows[0], error: null };
      if (rows.length === 0 && this.mode === "maybe") return { data: null, error: null };
      return { data: null, error: dbErr("JSON object requested, multiple (or no) rows returned", "PGRST116") };
    }
    embed(db, row, uid) {
      const out = { ...row };
      embedsOf(this.cols).forEach(e => {
        if (e.table === "profiles") {
          const col = e.hint || "id";
          const p = db.profiles.find(x => x.id === row[col]);
          out[e.alias] = p && visible(db, "profiles", p, uid) ? { full_name: p.full_name } : null;
        } else if (EMBEDS[e.table]) {
          out[e.alias] = db[EMBEDS[e.table].source].find(x => x.id === row[EMBEDS[e.table].column]) || null;
        }
      });
      return out;
    }

    async run() {
      await wait();
      const db = read();
      const uid = this.uidFn();
      if (db.failTable === this.table) return { data: null, error: dbErr("relation does not exist", "42P01") };
      if (this.table.startsWith("rpc:")) return this.runRpc(db, uid);
      const rows = db[this.table];
      const role = roleOf(db, uid);
      if (this.op === "select") {
        let out = rows.filter(r => visible(db, this.table, r, uid)).filter(r => this.filters.every(f => f(r)));
        this.orders.slice().reverse().forEach(([c, dir]) => out.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * dir));
        const total = out.length;
        if (this.rng) out = out.slice(this.rng[0], this.rng[1] + 1);
        if (this.lim) out = out.slice(0, this.lim);
        if (this.head) return { data: null, error: null, count: total };
        return this.shape(out.map(r => this.embed(db, r, uid)), this.wantCount ? total : undefined);
      }
      if (this.op === "update" || this.op === "delete") {
        const targets = rows.filter(r => visible(db, this.table, r, uid) || (this.table === "office_hours" || this.table === "appointment_settings" || this.table === "office_closures" || this.table === "announcements" || this.table === "document_types"))
          .filter(r => this.filters.every(f => f(r)));
        if (this.op === "delete") {
          const err = this.checkDelete(role);
          if (err) return { data: null, error: err };
          db[this.table] = rows.filter(r => !targets.includes(r)); write(db);
          return { data: null, error: null };
        }
        const result = [];
        for (const r of targets) {
          const err = this.applyUpdate(db, r, uid, role);
          if (err) return { data: null, error: err };
          result.push(r);
        }
        write(db);
        return this.returning ? this.shape(result.map(r => ({ ...r }))) : { data: null, error: null };
      }
      const made = this.applyInsert(db, uid, role);
      if (made.error) return { data: null, error: made.error };
      write(db);
      return this.returning ? this.shape([{ ...made.row }]) : { data: null, error: null };
    }

    checkDelete(role) {
      if (this.table === "announcements") return role === "admin" ? null : denied();
      if (this.table === "office_closures") return FRONT.includes(role) ? null : denied();
      return denied();
    }

    runRpc(db, uid) {
      const name = this.table.slice(4), a = this.rpcArgs || {}, role = roleOf(db, uid);
      if (name === "get_available_slots") return role ? { data: slotsFor(db, a.p_date), error: null } : { data: null, error: rule("Not authorized") };
      if (name === "log_client_event") {
        const frontActions = ["resident.export", "resident.import", "document.print"], moneyActions = ["payment.export", "payment.print"];
        if (a.p_action === "report.export") { if (!["admin", "secretary", "treasurer", "official"].includes(role)) return { data: null, error: rule("Not authorized") }; }
        else if (frontActions.includes(a.p_action)) { if (!FRONT.includes(role)) return { data: null, error: rule("Not authorized") }; }
        else if (moneyActions.includes(a.p_action)) { if (!["admin", "treasurer"].includes(role)) return { data: null, error: rule("Not authorized") }; }
        else return { data: null, error: rule("Unknown action") };
        audit(db, uid, a.p_action, "client", a.p_record, { count: a.p_count }); write(db); return { data: null, error: null };
      }
      if (name === "report_summary") return reportSummary(db, uid, a);
      if (name === "find_request_for_payment") {
        if (!["admin", "treasurer"].includes(role)) return { data: null, error: rule("Not authorized") };
        const r = db.document_requests.find(x => x.reference_no.toUpperCase() === String(a.p_reference).trim().toUpperCase());
        if (!r) return { data: [], error: null };
        const res = db.residents.find(x => x.id === r.resident_id), type = db.document_types.find(x => x.id === r.document_type_id);
        return { data: [{ id: r.id, reference_no: r.reference_no, payer_name: (res.first_name + " " + res.last_name).trim(), document_name: type.name, fee_amount: r.fee_amount, status: r.status,
          already_paid: db.payments.some(p => p.request_id === r.id && p.status === "recorded") }], error: null };
      }
      if (name === "search_residents_basic") {
        if (!["admin", "secretary", "treasurer"].includes(role)) return { data: null, error: rule("Not authorized") };
        const q = String(a.p_query || "").trim().toLowerCase();
        if (q.length < 2) return { data: [], error: null };
        return { data: db.residents.filter(r => r.status === "active" && (r.first_name + " " + r.last_name).toLowerCase().includes(q)).slice(0, 15)
          .map(r => ({ id: r.id, full_name: (r.first_name + " " + r.last_name).trim(), purok: r.purok })), error: null };
      }
      if (name === "request_payment_status") {
        if (!["admin", "secretary", "treasurer"].includes(role)) return { data: null, error: rule("Not authorized") };
        const r = db.document_requests.find(x => x.id === a.p_request_id);
        if (!r) return { data: [], error: null };
        const pay = db.payments.find(p => p.request_id === r.id && p.status === "recorded");
        return { data: [{ fee_amount: r.fee_amount, is_paid: Boolean(pay), payment_reference: pay ? pay.reference_no : null, paid_at: pay ? pay.paid_at : null }], error: null };
      }
      if (name === "verify_resident_account") {
        if (!FRONT.includes(role)) return { data: null, error: rule("Not authorized") };
        const prof = db.profiles.find(p => p.id === a.p_profile_id && p.role === "resident" && p.status === "pending");
        if (!prof) return { data: null, error: rule("This account is not a resident account awaiting verification") };
        const res = db.residents.find(r => r.id === a.p_resident_id && !r.profile_id);
        if (!res) return { data: null, error: rule("Resident record not found or already linked to an account") };
        res.profile_id = prof.id; prof.status = "active";
        notify(db, prof.id, "Account verified", "Your account is active. You can now use barangay services.", "overview");
        audit(db, uid, "account.changed", "profiles", prof.id, { status_from: "pending", status_to: "active" });
        write(db); return { data: null, error: null };
      }
      return { data: null, error: dbErr("function not found", "42883") };
    }

    applyUpdate(db, r, uid, role) {
      const p = this.payload, t = this.table;
      if (t === "profiles") {
        const roleChanged = p.role !== undefined && p.role !== r.role, statusChanged = p.status !== undefined && p.status !== r.status;
        if (r.id === uid && (roleChanged || statusChanged)) return rule(role === "admin" ? "Administrators cannot change their own role or status" : "You cannot change your own role or status");
        if (r.id !== uid) {
          if (role === "secretary" && (r.role !== "resident" || roleChanged || p.full_name !== undefined)) return rule("Secretaries may only change the status of resident accounts");
          if (role !== "admin" && role !== "secretary") return denied();
        }
        if (p.phone && !PHONE.test(p.phone)) return dbErr("check constraint", "23514");
        const was = r.status;
        Object.assign(r, p);
        if (roleChanged || statusChanged) audit(db, uid, "account.changed", "profiles", r.id, { role_to: r.role, role_from: roleChanged ? "?" : r.role, status_from: was, status_to: r.status });
        return null;
      }
      if (t === "notifications") { r.is_read = p.is_read; return null; }
      if (t === "document_requests") return this.updateRequest(db, r, p, uid, role);
      if (t === "appointments") return this.updateAppointment(db, r, p, uid, role);
      if (t === "concerns") return this.updateConcern(db, r, p, uid, role);
      if (t === "office_hours" || t === "appointment_settings" || t === "appointment_services") { if (role !== "admin") return denied(); Object.assign(r, p); return null; }
      if (t === "residents") { if (!FRONT.includes(role)) return denied(); return this.checkResident({ ...r, ...p }, db, r.id) || (Object.assign(r, p), audit(db, uid, "resident.update", "residents", r.id), null); }
      if (t === "announcements") { if (!FRONT.includes(role)) return denied(); Object.assign(r, p); return null; }
      if (t === "document_types") {
        if (!["admin", "secretary", "treasurer"].includes(role)) return denied();
        if (role === "treasurer" && Object.keys(p).some(k => k !== "fee")) return rule("Treasurers may only change service fees");
        if (p.fee !== undefined && !(Number(p.fee) >= 0)) return dbErr("check", "23514");
        Object.assign(r, p); return null;
      }
      if (t === "payments") {
        if (!["admin", "treasurer"].includes(role)) return denied();
        if (r.status !== "recorded" || p.status !== "voided") return rule("Recorded payments can only be voided");
        if (Object.keys(p).some(k => !["status", "void_reason"].includes(k))) return rule("Payment details cannot be edited. Void the record and enter a new one.");
        if (!(p.void_reason || "").trim()) return rule("A reason is required to void a payment");
        r.status = "voided"; r.void_reason = p.void_reason; r.voided_at = nowIso(); r.voided_by = uid;
        audit(db, uid, "payment.voided", "payments", r.id, { amount: r.amount }); return null;
      }
      return dbErr("permission denied", "42501");
    }

    updateRequest(db, r, p, uid, role) {
      if (role === "resident") {
        if (p.status !== "cancelled" || !["submitted", "under_review"].includes(r.status)) return rule("You can only cancel your own pending requests");
        r.status = "cancelled"; history(db, r, "submitted", "cancelled"); return null;
      }
      if (!FRONT.includes(role)) return denied();
      const from = r.status, to = p.status;
      if (p.staff_remarks !== undefined) r.staff_remarks = p.staff_remarks;
      if (to !== undefined && to !== from) {
        const ok = (from === "submitted" && ["under_review", "approved", "rejected", "cancelled"].includes(to)) || (from === "under_review" && ["approved", "rejected", "cancelled"].includes(to)) || (from === "approved" && to === "released");
        if (!ok) return rule("Invalid status change: " + from + " to " + to);
        if (to === "rejected" && !(r.staff_remarks || "").trim()) return rule("A remark is required when rejecting a request");
        if (to === "released") {
          if (r.fee_amount > 0 && !db.payments.some(x => x.request_id === r.id && x.status === "recorded")) return rule("A recorded payment is required before this document can be released");
          r.released_at = nowIso();
        }
        r.status = to; r.reviewed_by = uid;
        history(db, r, from, to, r.staff_remarks);
        audit(db, uid, "request.status", "document_requests", r.id, { from, to });
        const type = db.document_types.find(x => x.id === r.document_type_id);
        if (uid !== r.requested_by) notify(db, r.requested_by, "Request update: " + type.name, "Request " + r.reference_no + " is now " + to.replace("_", " ") + ".", "requests");
      }
      return null;
    }

    updateAppointment(db, r, p, uid, role) {
      const startMs = new Date(r.appointment_date + "T" + r.start_time + "+08:00").getTime();
      if (role === "resident") {
        if (p.status !== "cancelled" || !["pending", "confirmed"].includes(r.status) || startMs <= Date.now()) return rule("You can only cancel your own upcoming appointments");
        r.status = "cancelled"; return null;
      }
      if (!FRONT.includes(role)) return denied();
      const from = r.status, to = p.status;
      if (to !== undefined && to !== from) {
        const ok = (from === "pending" && ["confirmed", "declined", "cancelled"].includes(to)) || (from === "confirmed" && ["completed", "no_show", "cancelled"].includes(to));
        if (!ok) return rule("Invalid status change: " + from + " to " + to);
        if (["completed", "no_show"].includes(to) && startMs > Date.now()) return rule("An appointment cannot be marked " + to + " before it takes place");
        const remark = p.staff_remarks !== undefined ? p.staff_remarks : r.staff_remarks;
        if (to === "declined" && !(remark || "").trim()) return rule("A remark is required when declining an appointment");
        r.status = to; r.handled_by = uid;
        if (p.staff_remarks !== undefined) r.staff_remarks = p.staff_remarks;
        audit(db, uid, "appointment.status", "appointments", r.id, { from, to });
        notify(db, r.booked_by, "Appointment update", "Appointment " + r.reference_no + " is now " + to.replace("_", " ") + ".", "appointments");
      }
      return null;
    }

    updateConcern(db, r, p, uid, role) {
      if (!CONCERN_STAFF.includes(role)) return denied();
      if (p.assigned_to) {
        const person = db.profiles.find(x => x.id === p.assigned_to);
        if (!person || person.status !== "active" || !CONCERN_STAFF.includes(person.role)) return rule("Concerns can only be assigned to active barangay staff");
      }
      const from = r.status;
      if (p.status === "resolved" && from !== "resolved") {
        const notes = p.resolution_notes !== undefined ? p.resolution_notes : r.resolution_notes;
        if (!(notes || "").trim()) return rule("Resolution notes are required to mark a concern as resolved");
        r.resolved_at = nowIso();
      }
      Object.assign(r, p);
      if (p.status && p.status !== from) {
        audit(db, uid, "concern.updated", "concerns", r.id, { status_from: from, status_to: p.status });
        notify(db, r.submitted_by, "Concern update", "Your concern " + r.reference_no + " is now " + p.status.replace("_", " ") + ".", "concerns");
      }
      return null;
    }

    checkResident(row, db, selfId) {
      if (row.contact_number && !PHONE.test(row.contact_number)) return dbErr("check constraint", "23514");
      const key = x => [x.first_name, x.last_name, x.birthdate, x.middle_name || ""].map(v => String(v).trim().toLowerCase()).join("|");
      if (db.residents.some(x => x.id !== selfId && key(x) === key(row))) return dbErr('duplicate key value violates unique constraint "residents_no_duplicates"', "23505");
      return null;
    }

    applyInsert(db, uid, role) {
      const p = this.payload, t = this.table;
      const me = db.residents.find(r => r.profile_id === uid);
      if (t === "document_requests") {
        if (!me || p.resident_id !== me.id) return { error: denied() };
        const type = db.document_types.find(x => x.id === p.document_type_id);
        if (!type || !type.is_active) return { error: rule("This document type is not available") };
        if (!p.purpose || p.purpose.trim().length < 3) return { error: dbErr("check", "23514") };
        const row = { id: "req" + (db.document_requests.length + 1), reference_no: nextNo(db, "req", "BF"), resident_id: p.resident_id, requested_by: uid,
          document_type_id: p.document_type_id, purpose: p.purpose, pickup_preference: p.pickup_preference || "pickup", fee_amount: type.fee,
          status: "submitted", staff_remarks: null, created_at: nowIso(), released_at: null };
        db.document_requests.push(row); history(db, row, null, "submitted");
        audit(db, uid, "request.submitted", "document_requests", row.id, { status: "submitted" });
        return { row };
      }
      if (t === "concerns") {
        if ((p.description || "").trim().length < 10 || (p.location || "").trim().length < 3) return { error: dbErr("check", "23514") };
        const row = { id: "con" + (db.concerns.length + 1), reference_no: nextNo(db, "con", "CN"), submitted_by: uid, category: p.category, location: p.location,
          description: p.description, status: "submitted", assigned_to: null, resolution_notes: null, resolved_at: null, created_at: nowIso() };
        db.concerns.push(row); audit(db, uid, "concern.submitted", "concerns", row.id, {}); return { row };
      }
      if (t === "concern_updates") {
        const c = db.concerns.find(x => x.id === p.concern_id);
        const staffOk = CONCERN_STAFF.includes(role) && c;
        const ownerOk = role === "resident" && c && c.submitted_by === uid && !p.is_internal && !["resolved", "dismissed"].includes(c.status);
        if (!staffOk && !ownerOk) return { error: denied() };
        const row = { id: "n" + (db.concern_updates.length + 1), concern_id: p.concern_id, author_id: uid, note: p.note, is_internal: Boolean(p.is_internal), created_at: nowIso() };
        db.concern_updates.push(row);
        if (!row.is_internal && c.submitted_by !== uid) notify(db, c.submitted_by, "New response on your concern", "The barangay added a note to concern " + c.reference_no + ".", "concerns");
        return { row };
      }
      if (t === "attachments") {
        if (!["image/jpeg", "image/png", "application/pdf"].includes(p.mime_type) || p.size_bytes > 5242880 || !p.storage_path.startsWith(uid + "/")) return { error: dbErr("check", "23514") };
        if (db.failAttachmentRow) return { error: denied() };
        const row = { id: "a" + (db.attachments.length + 1), uploaded_by: uid, created_at: nowIso(), ...p };
        db.attachments.push(row); return { row };
      }
      if (t === "appointments") return this.insertAppointment(db, uid, p);
      if (t === "residents") {
        if (!FRONT.includes(role)) return { error: denied() };
        const err = this.checkResident(p, db, null);
        if (err) return { error: err };
        const row = { id: "r" + Math.random().toString(36).slice(2, 8), profile_id: null, created_by: uid, status: "active", ...p };
        db.residents.push(row); audit(db, uid, "resident.insert", "residents", row.id); return { row };
      }
      if (t === "households") {
        if (!FRONT.includes(role)) return { error: denied() };
        if (p.household_no && db.households.some(h => h.household_no === p.household_no)) return { error: dbErr('duplicate key value violates unique constraint "households_household_no_key"', "23505") };
        const row = { id: "h" + Math.random().toString(36).slice(2, 8), ...p }; db.households.push(row); return { row };
      }
      if (t === "announcements") {
        if (!FRONT.includes(role)) return { error: denied() };
        const row = { id: "an" + Math.random().toString(36).slice(2, 8), created_by: uid, created_at: nowIso(), ...p }; db.announcements.push(row); return { row };
      }
      if (t === "document_types") {
        if (!FRONT.includes(role)) return { error: denied() };
        if (db.document_types.some(x => x.code === p.code)) return { error: dbErr('duplicate key value violates unique constraint "document_types_code_key"', "23505") };
        const row = { id: "dt" + Math.random().toString(36).slice(2, 8), ...p }; db.document_types.push(row); return { row };
      }
      if (t === "payments") {
        if (!["admin", "treasurer"].includes(role)) return { error: denied() };
        if (!(Number(p.amount) > 0) || Number(p.amount) >= 1000000) return { error: dbErr("check", "23514") };
        let resident, service = null;
        if (p.request_id) {
          const req = db.document_requests.find(x => x.id === p.request_id);
          if (!req) return { error: rule("Request not found") };
          if (["rejected", "cancelled"].includes(req.status)) return { error: rule("Payments cannot be recorded for a " + req.status + " request") };
          if (Number(p.amount) < Number(req.fee_amount)) return { error: rule("The amount is less than the fee for this request (" + req.fee_amount + ")") };
          if (db.payments.some(x => x.request_id === req.id && x.status === "recorded")) return { error: dbErr('duplicate key value violates unique constraint "payments_one_active_per_request"', "23505") };
          resident = db.residents.find(x => x.id === req.resident_id); service = db.document_types.find(x => x.id === req.document_type_id).name;
        } else resident = db.residents.find(x => x.id === p.resident_id);
        if (!resident) return { error: rule("Resident not found") };
        const orNo = (p.or_number || "").trim() || null;
        if (orNo && db.payments.some(x => x.or_number === orNo)) return { error: dbErr('duplicate key value violates unique constraint "payments_or_number_unique"', "23505") };
        const row = { id: "pay" + Math.random().toString(36).slice(2, 8), reference_no: nextNo(db, "pay", "PAY"), request_id: p.request_id || null, resident_id: resident.id,
          payer_name: (resident.first_name + " " + resident.last_name).trim(), service_name: service, description: p.description, amount: Number(p.amount), method: p.method,
          transaction_ref: (p.transaction_ref || "").trim() || null, or_number: orNo, status: "recorded", paid_at: nowIso(), recorded_by: uid, void_reason: null, voided_at: null };
        db.payments.push(row); audit(db, uid, "payment.recorded", "payments", row.id, { amount: row.amount }); return { row };
      }
      if (t === "office_closures") {
        if (!FRONT.includes(role)) return { error: denied() };
        if (db.office_closures.some(c => c.closure_date === p.closure_date)) return { error: dbErr("duplicate key value violates unique constraint", "23505") };
        const row = { ...p }; db.office_closures.push(row); return { row };
      }
      return { error: dbErr("permission denied", "42501") };
    }

    insertAppointment(db, uid, p) {
      const s = db.appointment_settings[0];
      const fail = (m) => ({ error: rule(m) });
      const h = db.office_hours.find(r => r.weekday === dow(p.appointment_date));
      if (!h || !h.is_open || db.office_closures.some(c => c.closure_date === p.appointment_date)) return fail("The barangay office is closed on that day");
      if (mins(p.start_time) % s.slot_minutes !== 0) return fail("Please choose one of the available time slots");
      const end = mins(p.start_time) + s.slot_minutes;
      const startMs = new Date(p.appointment_date + "T" + p.start_time + "+08:00").getTime();
      if (startMs < Date.now() + s.min_notice_hours * 3600 * 1000) return fail("Appointments must be booked at least " + s.min_notice_hours + " hour(s) ahead");
      const taken = db.appointments.filter(a => a.appointment_date === p.appointment_date && ["pending", "confirmed"].includes(a.status) && mins(a.start_time) < end && mins(a.end_time) > mins(p.start_time)).length;
      if (taken >= s.max_per_slot) return fail("That time slot is already full. Please choose another.");
      const active = db.appointments.filter(a => a.booked_by === uid && ["pending", "confirmed"].includes(a.status) && new Date(a.appointment_date + "T" + a.start_time + "+08:00").getTime() > Date.now()).length;
      if (active >= s.max_active_per_user) return fail("You already have " + active + " upcoming appointments. Cancel one to book another.");
      const row = { id: "ap" + (db.appointments.length + 1), reference_no: nextNo(db, "ap", "APPT"), booked_by: uid, service_id: p.service_id,
        appointment_date: p.appointment_date, start_time: p.start_time, end_time: hhmmss(end), status: "pending", notes: p.notes, staff_remarks: null, created_at: nowIso() };
      db.appointments.push(row); audit(db, uid, "appointment.booked", "appointments", row.id, {}); return { row };
    }
  }

  window.supabase = {
    createClient(url, key, options) {
      const store = options.auth.storage;       // the page's own storage adapter is used
      const listeners = [];
      const session = () => { const v = store.getItem(KEY); return v ? JSON.parse(v) : null; };
      const emit = (event) => listeners.forEach(cb => cb(event, null));

      const auth = {
        async signInWithPassword({ email, password }) {
          await wait();
          const db = read();
          const u = db.users.find(x => x.email === email);
          if (!u || u.password !== password) {
            return { data: { user: null, session: null }, error: { message: "Invalid login credentials", code: "invalid_credentials", status: 400 } };
          }
          if (!u.confirmed) {
            return { data: { user: null, session: null }, error: { message: "Email not confirmed", code: "email_not_confirmed", status: 400 } };
          }
          const s = { user: { id: u.id, email: u.email } };
          store.setItem(KEY, JSON.stringify(s));
          return { data: { user: s.user, session: s }, error: null };
        },
        async signUp({ email, password, options }) {
          await wait();
          const db = read();
          db.signups.push({ email, hasPassword: !!password, data: options && options.data, redirect: options && options.emailRedirectTo });
          if (!db.users.find(x => x.email === email)) {
            const id = "u" + (db.users.length + 1);
            db.users.push({ id, email, password, confirmed: Boolean(window.__BF_DEMO__) });
            db.profiles.push({ id, email, full_name: (options.data || {}).full_name || "", phone: null, role: "resident", status: "pending", created_at: new Date().toISOString() });
          }
          write(db);
          return { data: { user: { id: "x" }, session: null }, error: null };
        },
        async signOut() { store.removeItem(KEY); emit("SIGNED_OUT"); return { error: null }; },
        async getUser() {
          const s = session();
          const u = s && read().users.find(x => x.id === s.user.id);
          if (!u) return { data: { user: null }, error: { message: "Auth session missing!" } };
          return { data: { user: s.user }, error: null };
        },
        onAuthStateChange(cb) {
          listeners.push(cb);
          // Simulates opening a valid reset link: #type=recovery&uid=u1
          const hash = new URLSearchParams(location.hash.slice(1));
          if (hash.get("type") === "recovery") {
            setTimeout(() => {
              const uid = hash.get("uid");
              const u = read().users.find(x => x.id === uid);
              if (u) { store.setItem(KEY, JSON.stringify({ user: { id: u.id, email: u.email } })); cb("PASSWORD_RECOVERY", null); }
            }, 60);
          }
          return { data: { subscription: { unsubscribe() {} } } };
        },
        async resetPasswordForEmail(email, opts) {
          await wait();
          const db = read(); db.resets.push({ email, redirectTo: opts && opts.redirectTo }); write(db);
          return { data: {}, error: null };
        },
        async updateUser({ password }) {
          await wait();
          const s = session(); const db = read();
          const u = db.users.find(x => x.id === s.user.id);
          if (u.password === password) return { data: null, error: { message: "New password should be different from the old password.", code: "same_password" } };
          u.password = password; write(db);
          return { data: { user: s.user }, error: null };
        }
      };

      const currentUid = () => { const s = session(); return s ? s.user.id : null; };
      return {
        auth,
        from(table) { return new Query(table, currentUid); },
        rpc(name, args) { return new Query("rpc:" + name, currentUid, args); },
        storage: {
          from(bucket) {
            return {
              async upload(path, file, opts) {
                await wait();
                const db = read();
                if (db.failUpload) return { data: null, error: { message: "upload failed" } };
                if (path.split("/")[0] !== currentUid()) return { data: null, error: { message: "new row violates row-level security policy" } };
                db.uploads.push({ bucket, path, size: file.size, contentType: opts && opts.contentType });
                files.set(path, file);
                write(db);
                return { data: { path }, error: null };
              },
              async remove(paths) {
                const db = read(); db.uploads = db.uploads.filter(u => !paths.includes(u.path)); write(db);
                return { data: [], error: null };
              },
              async createSignedUrl(path) {
                const db = read();
                if (!db.uploads.find(u => u.path === path)) return { data: null, error: { message: "Object not found" } };
                // A link that really opens: the file itself while this page is open, otherwise a short note.
                const blob = files.get(path) || new Blob(["This is a demo. The uploaded file was not kept after the page was reloaded."], { type: "text/plain" });
                return { data: { signedUrl: URL.createObjectURL(blob) }, error: null };
              }
            };
          }
        }
      };
    }
  };
})();
