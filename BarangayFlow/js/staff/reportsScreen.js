// Reports: totals for a date range, split into tabs. Which tabs appear depends on the
// person's role, because the database only sends the sections that role may see.
// Reports contain counts and sums only, never names.
import { el, clear, emptyState, dataTable, tabBar, setError } from "../dom.js";
import * as api from "../staffData.js";
import { METHOD_LABELS, formatMoney } from "../finance.js";
import { barList, columnChart } from "../charts.js";
import { monthsBetween, monthLabel, mergeMonthly, percent, relabel, centsOf, describeFilters, exportRows } from "../reports.js";
import { REQUEST_STATUS, CONCERN_STATUS, APPOINTMENT_STATUS, CONCERN_CATEGORIES, SEX_LABELS, CIVIL_LABELS, RESIDENT_STATUS_LABELS, ACTION_LABELS } from "../labels.js";
import { manilaParts } from "../schedule.js";
import { toCsv, downloadText } from "../csv.js";
import { onViewShown, toast } from "../shell.js";
import { submitWith } from "./ui.js";

const today = () => manilaParts().dateStr;
const state = { from: today().slice(0, 8) + "01", to: today(), documentType: "", concernCategory: "", purok: "", tab: "monthly", data: null, rows: [] };
const TAB_LABELS = { monthly: "Monthly activity", population: "Population", requests: "Document requests", concerns: "Concerns", appointments: "Appointments", finance: "Finance", activity: "Activity log" };
const labelsOf = (statusMap) => Object.fromEntries(Object.entries(statusMap).map(([k, v]) => [k, v.label]));
const asItems = (list) => list.map(i => ({ label: i.label, value: i.count }));
const sum = (list, field = "count") => (list || []).reduce((n, x) => n + Number(x[field] || 0), 0);

const card = (label, value, note) => el("div", { class: "queue-card static has-work" }, el("span", { text: label }), el("b", { text: String(value) }), el("span", { text: note || "\u00a0" }));
const cards = (...items) => el("div", { class: "queue-grid report-cards" }, items);
const section = (title, ...content) => el("div", { class: "report-section" }, el("h4", { class: "modal-sub", text: title }), ...content);
const hours = (h) => h === null || h === undefined ? "—" : h >= 48 ? `${(h / 24).toFixed(1)} days` : `${h} hours`;
const days = (d) => d === null || d === undefined ? "—" : `${d} days`;

// Each renderer returns { node, rows } where rows feed the CSV export.
function monthlyPoints(months, list, field = "count", asMoney = false) {
  const merged = mergeMonthly(months, { v: list }, { v: field });
  return merged.map(r => ({ label: monthLabel(r.month).replace(" 20", " ’"), value: asMoney ? centsOf(r.v) : r.v }));
}

const RENDER = {
  population(d) {
    const p = d.population;
    const groups = [
      ["By sex", relabel(p.by_sex, SEX_LABELS)], ["By age group", p.by_age], ["By civil status", relabel(p.by_civil_status, CIVIL_LABELS)],
      ["By record status", relabel(p.by_status, RESIDENT_STATUS_LABELS)], ["By purok (active residents)", p.by_purok]
    ];
    return {
      node: el("div", {},
        el("p", { class: "small-muted", text: "As of today. The date range does not apply. The purok filter applies to everything except the purok list." }),
        cards(card("Active residents", p.total), card("Households", p.households), card("Residents with an account", p.linked_accounts, percent(p.linked_accounts, p.total) + " of active"), card("All records", p.all_records)),
        ...groups.map(([title, list]) => section(title, barList(asItems(list), { emptyText: "No residents recorded." })))),
      rows: groups.flatMap(([title, list]) => exportRows("Population: " + title, list))
    };
  },
  requests(d) {
    const r = d.requests, months = monthsBetween(state.from, state.to);
    const status = relabel(r.by_status, labelsOf(REQUEST_STATUS));
    return {
      node: el("div", {},
        cards(card("Requests received", r.total), card("Released", r.released, percent(r.released, r.total) + " of received"), card("Average time to a decision", hours(r.avg_hours_to_decision), "From submission to approval or rejection")),
        section("By status", barList(asItems(status), { emptyText: "No requests in these dates." })),
        section("By document", barList(asItems(r.by_type), { emptyText: "No requests in these dates." })),
        section("Received per month", columnChart(monthlyPoints(months, r.by_month), { title: "Requests received per month" }))),
      rows: [...exportRows("Requests: by status", status), ...exportRows("Requests: by document", r.by_type), ...exportRows("Requests: per month", r.by_month.map(m => ({ label: monthLabel(m.month), count: m.count })))]
    };
  },
  concerns(d) {
    const c = d.concerns, months = monthsBetween(state.from, state.to);
    const status = relabel(c.by_status, labelsOf(CONCERN_STATUS)), category = relabel(c.by_category, CONCERN_CATEGORIES);
    return {
      node: el("div", {},
        cards(card("Concerns received", c.total), card("Resolved", c.resolved, percent(c.resolved, c.total) + " of received"), card("Open now", c.open_now, "As of today"), card("Average time to resolve", days(c.avg_days_to_resolve))),
        section("By status", barList(asItems(status), { emptyText: "No concerns in these dates." })),
        section("By category", barList(asItems(category), { emptyText: "No concerns in these dates." })),
        section("Received per month", columnChart(monthlyPoints(months, c.by_month), { title: "Concerns received per month" }))),
      rows: [...exportRows("Concerns: by status", status), ...exportRows("Concerns: by category", category), ...exportRows("Concerns: per month", c.by_month.map(m => ({ label: monthLabel(m.month), count: m.count })))]
    };
  },
  appointments(d) {
    const a = d.appointments, months = monthsBetween(state.from, state.to);
    const status = relabel(a.by_status, labelsOf(APPOINTMENT_STATUS));
    return {
      node: el("div", {},
        cards(card("Appointments", a.total), card("Completed", a.completed), card("Missed", a.no_show, percent(a.no_show, a.completed + a.no_show) + " of visits that took place")),
        section("By status", barList(asItems(status), { emptyText: "No appointments in these dates." })),
        section("By service", barList(asItems(a.by_service), { emptyText: "No appointments in these dates." })),
        section("Per month", columnChart(monthlyPoints(months, a.by_month), { title: "Appointments per month" }))),
      rows: [...exportRows("Appointments: by status", status), ...exportRows("Appointments: by service", a.by_service), ...exportRows("Appointments: per month", a.by_month.map(m => ({ label: monthLabel(m.month), count: m.count })))]
    };
  },
  finance(d) {
    const f = d.finance, months = monthsBetween(state.from, state.to);
    const method = relabel(f.by_method, METHOD_LABELS);
    const money = (list) => list.map(i => ({ label: i.label, value: centsOf(i.total) }));
    return {
      node: el("div", {},
        cards(card("Total collected", formatMoney(centsOf(f.collected)), "Recorded payments only"), card("Payments recorded", f.recorded_count), card("Voided", f.voided_count, f.voided_count ? formatMoney(centsOf(f.voided_amount)) + " not counted" : "None")),
        section("By payment method", barList(money(method), { format: formatMoney, emptyText: "No payments in these dates." })),
        section("By service", barList(money(f.by_service), { format: formatMoney, emptyText: "No payments in these dates." })),
        section("Collected per month", columnChart(monthlyPoints(months, f.by_month, "total", true), { title: "Collected per month", format: (c) => formatMoney(c) }))),
      rows: [...exportRows("Finance: by method", method), ...exportRows("Finance: by service", f.by_service), ...exportRows("Finance: per month", f.by_month.map(m => ({ label: monthLabel(m.month), count: m.count, total: m.total })))]
    };
  },
  activity(d) {
    const a = d.activity, months = monthsBetween(state.from, state.to);
    const actions = relabel(a.by_action, ACTION_LABELS);
    return {
      node: el("div", {},
        cards(card("Actions recorded", a.total)),
        section("By action", barList(asItems(actions), { emptyText: "Nothing was recorded in these dates." })),
        section("Per month", columnChart(monthlyPoints(months, a.by_month), { title: "Actions recorded per month" }))),
      rows: [...exportRows("Activity: by action", actions), ...exportRows("Activity: per month", a.by_month.map(m => ({ label: monthLabel(m.month), count: m.count })))]
    };
  },
  monthly(d) {
    const months = monthsBetween(state.from, state.to);
    const columns = [];
    const series = {}, fields = {};
    const add = (key, label, list, field = "count", money = false) => { if (list) { columns.push({ key, label, money }); series[key] = list; fields[key] = field; } };
    if (d.requests) { add("req", "Requests received", d.requests.by_month); add("rel", "Requests released", d.requests.released_by_month); }
    if (d.concerns) { add("con", "Concerns received", d.concerns.by_month); add("res", "Concerns resolved", d.concerns.resolved_by_month); }
    if (d.appointments) add("apt", "Appointments", d.appointments.by_month);
    if (d.finance) add("fin", "Collected", d.finance.by_month, "total", true);
    if (d.activity) add("act", "Actions logged", d.activity.by_month);
    const rows = mergeMonthly(months, series, fields);
    const fmt = (col, v) => col.money ? formatMoney(centsOf(v)) : String(v);
    const charts = columns.filter(c => ["req", "con", "fin"].includes(c.key)).map(c =>
      section(c.label + " per month", columnChart(rows.map(r => ({ label: monthLabel(r.month).replace(" 20", " ’"), value: c.money ? centsOf(r[c.key]) : r[c.key] })), { title: c.label + " per month", format: c.money ? formatMoney : String })));
    return {
      node: el("div", {},
        dataTable([{ label: "Month", cell: r => el("b", { class: "nowrap", text: monthLabel(r.month) }) }, ...columns.map(c => ({ label: c.label, cell: r => fmt(c, r[c.key]) }))], rows, "No months in this range."),
        ...charts),
      rows: rows.flatMap(r => columns.map(c => ({ report: "Monthly activity", group: `${monthLabel(r.month)}: ${c.label}`, count: c.money ? "" : r[c.key], amount: c.money ? (centsOf(r[c.key]) / 100).toFixed(2) : "" })))
    };
  }
};

function availableTabs(data) {
  const tabs = [];
  if (data.requests || data.concerns || data.appointments || data.finance || data.activity) tabs.push("monthly");
  ["population", "requests", "concerns", "appointments", "finance", "activity"].forEach(k => { if (data[k]) tabs.push(k); });
  return tabs;
}

function render() {
  const body = document.getElementById("rpBody");
  clear(body);
  if (!state.data) return;
  const tabs = availableTabs(state.data);
  if (!tabs.includes(state.tab)) state.tab = tabs[0];
  const tabsBox = document.getElementById("rpTabs");
  clear(tabsBox);
  tabsBox.append(tabBar(tabs.map(t => [t, TAB_LABELS[t]]), state.tab, key => { state.tab = key; render(); }));
  const result = RENDER[state.tab](state.data);
  state.rows = result.rows;
  body.append(result.node);
  document.getElementById("rpHint").textContent = `Dates are Philippine days, both included. Period: ${state.from} to ${state.to}.`;
}

let loadTicket = 0;     // if filters change while a report is still loading, only the newest answer is used

async function load() {
  const errorBox = document.getElementById("rpError");
  if (state.from > state.to) return setError(errorBox, "The start date must not be after the end date.");
  setError(errorBox, "");
  const ticket = ++loadTicket;
  const body = document.getElementById("rpBody");
  clear(body); body.append(emptyState("Calculating…"));
  try {
    const data = await api.getReportSummary(state);
    if (ticket !== loadTicket) return;
    state.data = data;
    fillPuroks();
    render();
  } catch (e) {
    if (ticket !== loadTicket) return;
    state.data = null; clear(body); body.append(emptyState(e.message));
  }
}

// The purok list comes from the report itself, so officials can filter without reading resident records.
function fillPuroks() {
  const select = document.getElementById("rpPurok");
  const list = state.data && state.data.population ? state.data.population.by_purok : null;
  if (!list || select.options.length > 1) return;
  list.forEach(p => select.append(el("option", { value: p.label, text: p.label })));
}

function exportCsv() {
  const button = document.getElementById("rpExport");
  const errorBox = document.getElementById("rpError");
  if (!state.data || state.rows.length === 0) return setError(errorBox, "There is nothing to export for these dates.");
  const typeSelect = document.getElementById("rpType"), catSelect = document.getElementById("rpCategory");
  const filters = describeFilters({
    documentTypeName: state.documentType ? typeSelect.selectedOptions[0].textContent : "",
    concernCategoryName: state.concernCategory ? catSelect.selectedOptions[0].textContent : "",
    purok: state.purok
  });
  const columns = [
    { label: "Report", value: r => r.report }, { label: "Period", value: () => `${state.from} to ${state.to}` }, { label: "Filters", value: () => filters },
    { label: "Group", value: r => r.group }, { label: "Count", value: r => r.count }, { label: "Amount (PHP)", value: r => r.amount }
  ];
  submitWith(button, "Preparing…", errorBox, async () => {
    await api.logEvent("report.export", state.rows.length);                // recorded before the file is made
    downloadText(`report-${state.tab}-${state.from}-to-${state.to}.csv`, toCsv(columns, state.rows));
    toast("The file contains totals only, no names.", "Report exported");
  });
}

async function init() {
  document.getElementById("rpFrom").value = state.from;
  document.getElementById("rpTo").value = state.to;
  const type = document.getElementById("rpType"), cat = document.getElementById("rpCategory");
  Object.entries(CONCERN_CATEGORIES).forEach(([v, l]) => cat.append(el("option", { value: v, text: l })));
  try { (await api.listAllDocTypes()).forEach(t => type.append(el("option", { value: t.id, text: t.name }))); } catch (e) { /* filter stays "all documents" */ }
}

const bind = (id, key, event = "change") => document.getElementById(id).addEventListener(event, e => { state[key] = e.target.value; if ((key === "from" || key === "to") && !e.target.value) return; load(); });
bind("rpFrom", "from"); bind("rpTo", "to"); bind("rpType", "documentType"); bind("rpCategory", "concernCategory"); bind("rpPurok", "purok");
document.getElementById("rpExport").addEventListener("click", exportCsv);
let started = false;
onViewShown(async name => { if (name === "s-reports") { if (!started) { started = true; await init(); } load(); } });
