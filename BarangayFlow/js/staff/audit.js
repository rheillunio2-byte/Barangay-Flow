// Admin: recent activity. Shows who did what and when, with ids only.
import { el, clear, emptyState, dataTable } from "../dom.js";
import * as api from "../staffData.js";
import { formatDateTime } from "../schedule.js";
import { onViewShown } from "../shell.js";
import { ACTION_LABELS as ACTIONS } from "../labels.js";


function summary(entry) {
  const d = entry.details || {};
  if (d.from || d.to) return `${d.from || "-"} → ${d.to}`;
  if (d.status_from || d.status_to) return `status ${d.status_from} → ${d.status_to}`;
  if (d.role_to) return `${d.role_from} → ${d.role_to}; ${d.status_from} → ${d.status_to}`;
  if (d.count !== undefined) return `${d.count} record(s)`;
  if (d.amount !== undefined) return `amount ${d.amount}`;
  return "";
}

async function load() {
  const list = document.getElementById("auditList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    const [rows, people] = await Promise.all([api.listAudit(), api.listProfiles()]);
    const names = new Map(people.map(p => [p.id, p.full_name || p.email]));
    clear(list);
    list.append(dataTable([
      { label: "When", cell: e => formatDateTime(e.created_at) },
      { label: "Who", cell: e => e.actor_id ? (names.get(e.actor_id) || "Unknown account") : "System or database admin" },
      { label: "Action", cell: e => [el("b", { text: ACTIONS[e.action] || e.action }), el("small", { text: summary(e) })] },
      { label: "Record", cell: e => e.record_id ? String(e.record_id).slice(0, 8) : "" }
    ], rows, "No activity recorded yet."));
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

onViewShown(name => { if (name === "s-audit") load(); });
