// Dashboard: what needs attention now, this month's numbers, charts, recent items and announcements.
// What each person sees depends on their role, and every number comes from the database.
import { myRole, hasRole } from "./app.js";
import { el, clear, emptyState, pill, dataTable } from "../dom.js";
import * as api from "../staffData.js";
import { summarize, formatMoney, METHOD_LABELS } from "../finance.js";
import { barList } from "../charts.js";
import { relabel, centsOf } from "../reports.js";
import { REQUEST_STATUS, CONCERN_STATUS, CONCERN_CATEGORIES, ANNOUNCEMENT_CATEGORIES, ACTION_LABELS } from "../labels.js";
import { manilaParts, formatDateShort, formatDateTime } from "../schedule.js";
import { onViewShown } from "../shell.js";
import { fullName } from "./ui.js";

const ACTION_CARDS = [
  { key: "requests",     label: "Requests to review",            view: "s-requests" },
  { key: "toRelease",    label: "Approved, awaiting release",    view: "s-requests" },
  { key: "appointments", label: "Appointments to confirm",       view: "s-appointments" },
  { key: "accounts",     label: "Accounts waiting for checking", view: "s-verify" },
  { key: "concerns",     label: "Open concerns",                 view: "s-concerns" }
];

const card = (label, value, note) => el("div", { class: "queue-card static has-work" }, el("span", { text: label }), el("b", { text: String(value) }), el("span", { text: note || "\u00a0" }));
const panel = (title, ...content) => el("section", { class: "panel dash-panel" }, el("h3", { text: title }), ...content);
const monthName = (dateStr) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(dateStr + "T00:00:00Z"));
const sum = (list, field = "count") => (list || []).reduce((n, x) => n + Number(x[field] || 0), 0);

async function renderActions() {
  const box = document.getElementById("queueCards");
  const note = document.getElementById("queueNote");
  clear(box);
  const counts = await api.getQueueCounts(myRole());
  ACTION_CARDS.filter(c => counts[c.key] !== undefined).forEach(c => {
    box.append(el("button", { class: "queue-card" + (counts[c.key] > 0 ? " has-work" : ""), type: "button", "data-go": c.view },
      el("span", { text: c.label }), el("b", { text: String(counts[c.key]) }), el("span", { text: counts[c.key] > 0 ? "Open →" : "Nothing waiting" })));
  });
  let shows = Object.keys(counts).length > 0;
  if (hasRole("admin", "treasurer")) {
    const day = manilaParts().dateStr;
    const { rows } = await api.listPaymentsInRange({ from: day, to: day });
    const s = summarize(rows);
    box.append(el("button", { class: "queue-card" + (s.recordedCount > 0 ? " has-work" : ""), type: "button", "data-go": "s-payments" },
      el("span", { text: "Collected today" }), el("b", { text: formatMoney(s.recordedCents) }), el("span", { text: `${s.recordedCount} payment(s) recorded →` })));
    shows = true;
  }
  note.hidden = shows;
  if (!note.hidden) note.textContent = "There is nothing assigned to your role on this page.";
}

function renderStats(report) {
  const box = document.getElementById("dashStats");
  clear(box);
  const { population: pop, requests: req, concerns: con, appointments: apt, finance: fin } = report;
  if (pop) box.append(card("Registered residents", pop.total, `${pop.households} household(s) · ${pop.linked_accounts} with an account`));
  if (req) box.append(card("Requests this month", req.total, `${req.released} released`));
  if (con) box.append(card("Open concerns now", con.open_now, `${sum(con.resolved_by_month)} resolved this month`));
  if (apt) box.append(card("Appointments this month", apt.total, `${apt.completed} completed · ${apt.no_show} missed`));
  if (fin) box.append(card("Collected this month", formatMoney(centsOf(fin.collected)), `${fin.recorded_count} payment(s)${fin.voided_count ? ` · ${fin.voided_count} voided` : ""}`));
}

async function recentPanels(panels) {
  const guard = async (title, work) => {
    const slot = panel(title, emptyState("Loading…")); panels.append(slot);
    try { const node = await work(); slot.replaceChildren(el("h3", { text: title }), node); }
    catch (e) { slot.replaceChildren(el("h3", { text: title }), emptyState(e.message)); }
  };
  if (hasRole("admin", "secretary")) {
    await guard("Recent requests", async () => dataTable([
      { label: "Reference", cell: r => [el("b", { text: r.reference_no }), el("small", { text: formatDateShort(r.created_at) })] },
      { label: "Document", cell: r => [r.document_types.name, el("small", { text: fullName(r.residents) })] },
      { label: "Status", cell: r => pill(REQUEST_STATUS[r.status].label, REQUEST_STATUS[r.status].pill) }
    ], (await api.listRequests(null)).slice(0, 5), "No requests yet."));
  }
  if (hasRole("official")) {
    await guard("Recent concerns", async () => dataTable([
      { label: "Reference", cell: c => [el("b", { text: c.reference_no }), el("small", { text: formatDateShort(c.created_at) })] },
      { label: "Concern", cell: c => [CONCERN_CATEGORIES[c.category], el("small", { text: c.location })] },
      { label: "Status", cell: c => pill(CONCERN_STATUS[c.status].label, CONCERN_STATUS[c.status].pill) }
    ], (await api.listConcerns(null)).slice(0, 5), "No concerns yet."));
  }
  if (hasRole("admin", "treasurer")) {
    await guard("Recent payments", async () => {
      const day = manilaParts().dateStr;
      const { rows } = await api.listPayments({ from: day.slice(0, 8) + "01", to: day }, 0);
      return dataTable([
        { label: "Record", cell: p => [el("b", { text: p.reference_no }), el("small", { text: formatDateTime(p.paid_at) })] },
        { label: "From", cell: p => p.payer_name },
        { label: "Amount", cell: p => el("b", { class: "nowrap", text: formatMoney(centsOf(p.amount)) }) },
        { label: "Status", cell: p => p.status === "recorded" ? pill("Recorded", "pill-ready") : pill("Voided", "pill-rejected") }
      ], rows.slice(0, 5), "No payments this month.");
    });
  }
  if (hasRole("admin")) {
    await guard("Recent activity", async () => {
      const [log, people] = await Promise.all([api.listAudit(), api.listProfiles()]);
      const names = new Map(people.map(p => [p.id, p.full_name || p.email]));
      return dataTable([
        { label: "When", cell: e => formatDateTime(e.created_at) },
        { label: "Who", cell: e => e.actor_id ? (names.get(e.actor_id) || "Unknown account") : "System" },
        { label: "Action", cell: e => ACTION_LABELS[e.action] || e.action }
      ], log.slice(0, 6), "No activity yet.");
    });
  }
}

async function announcementsPanel(panels) {
  const slot = panel("Announcements", emptyState("Loading…")); panels.append(slot);
  try {
    const now = Date.now();
    const live = (await api.listAnnouncements()).filter(a => a.status === "published"
      && (!a.publish_at || new Date(a.publish_at) <= now) && (!a.expires_at || new Date(a.expires_at) > now)).slice(0, 3);
    slot.replaceChildren(el("h3", { text: "Announcements" }), live.length === 0 ? emptyState("No announcements are showing right now.") :
      el("ul", { class: "recent-list" }, live.map(a => el("li", {},
        el("small", { text: `${ANNOUNCEMENT_CATEGORIES[a.category] || "ANNOUNCEMENT"} · ${formatDateShort(a.publish_at || a.created_at)}` }),
        el("b", { text: a.title }),
        el("p", { text: a.body.length > 140 ? a.body.slice(0, 137) + "…" : a.body })))));
  } catch (e) { slot.replaceChildren(el("h3", { text: "Announcements" }), emptyState(e.message)); }
}

async function load() {
  const today = manilaParts().dateStr;
  const from = today.slice(0, 8) + "01";
  document.getElementById("dashPeriod").textContent = `This month · ${monthName(today)}`;
  const panels = document.getElementById("dashPanels");
  clear(panels);
  try { await renderActions(); } catch (e) { document.getElementById("queueNote").hidden = false; document.getElementById("queueNote").textContent = e.message; }
  try {
    const report = await api.getReportSummary({ from, to: today });
    renderStats(report);
    if (report.requests) panels.append(panel("Requests this month, by status",
      barList(relabel(report.requests.by_status, Object.fromEntries(Object.entries(REQUEST_STATUS).map(([k, v]) => [k, v.label]))).map(i => ({ label: i.label, value: i.count })), { emptyText: "No requests this month." })));
    if (report.concerns) panels.append(panel("Concerns received this month, by category",
      barList(relabel(report.concerns.by_category, CONCERN_CATEGORIES).map(i => ({ label: i.label, value: i.count })), { emptyText: "No concerns this month." })));
    if (report.finance) panels.append(panel("Collected this month, by method",
      barList(relabel(report.finance.by_method, METHOD_LABELS).map(i => ({ label: i.label, value: centsOf(i.total) })), { format: formatMoney, emptyText: "No payments this month." })));
  } catch (e) { clear(document.getElementById("dashStats")); panels.append(panel("This month", emptyState(e.message))); }
  await recentPanels(panels);
  await announcementsPanel(panels);
}

onViewShown(name => { if (name === "queue") load(); });
