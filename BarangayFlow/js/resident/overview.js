// The Overview screen: summary numbers, recent requests and the latest announcement.
import { app, registerRenderer } from "./app.js";
import { el, clear, emptyState, pill } from "../dom.js";
import { REQUEST_STATUS, ANNOUNCEMENT_CATEGORIES } from "../labels.js";
import { formatDateShort, dayAndMonth, formatDateLong, formatTime12, isUpcoming } from "../schedule.js";
import { openModal, showView } from "../shell.js";

const ICONS = ["green", "peach", "blue"];
const pad = n => String(n).padStart(2, "0");

function render() {
  const active = app.requests.filter(r => ["submitted", "under_review", "approved"].includes(r.status));
  const awaiting = app.requests.filter(r => ["submitted", "under_review"].includes(r.status)).length;
  const upcoming = app.appointments
    .filter(a => ["pending", "confirmed"].includes(a.status) && isUpcoming(a.appointment_date, a.start_time))
    .sort((a, b) => (a.appointment_date + a.start_time).localeCompare(b.appointment_date + b.start_time));
  const openConcerns = app.concerns.filter(c => ["submitted", "under_review", "in_progress"].includes(c.status)).length;

  document.getElementById("statActiveNum").textContent = pad(active.length);
  document.getElementById("statActiveNote").textContent = active.length ? `${awaiting} awaiting review` : "No open requests";
  document.getElementById("statVisitsNum").textContent = pad(upcoming.length);
  document.getElementById("statVisitsNote").textContent = upcoming.length
    ? `${formatDateShort(upcoming[0].appointment_date)} · ${formatTime12(upcoming[0].start_time)}` : "Nothing booked";
  document.getElementById("statConcernsNum").textContent = pad(openConcerns);
  document.getElementById("statConcernsNote").textContent = openConcerns ? "Being handled" : "No open reports";
  document.getElementById("statNoticesNum").textContent = pad(app.announcements.length);
  document.getElementById("statNoticesNote").textContent = app.announcements.length ? "Read the bulletin" : "No announcements";
  document.getElementById("navRequestCount").textContent = String(active.length);
  document.getElementById("navRequestCount").hidden = active.length === 0;

  // Recent requests
  const recent = document.getElementById("recentRequests");
  clear(recent);
  if (app.requests.length === 0) {
    recent.append(emptyState("No requests yet. Start one from Document services."));
  } else {
    app.requests.slice(0, 3).forEach((r, i) => {
      const status = REQUEST_STATUS[r.status];
      recent.append(el("div", { class: "request-row" },
        el("div", { class: "doc-icon " + ICONS[i % 3], "aria-hidden": "true" }, "▤"),
        el("div", { class: "request-main" },
          el("b", { text: r.document_types.name }),
          el("small", { text: `${r.reference_no} · ${formatDateShort(r.created_at)}` })),
        pill(status.label, status.pill)));
    });
  }

  // Bulletin
  const box = document.getElementById("bulletinBody");
  clear(box);
  const latest = app.announcements[0];
  if (!latest) {
    box.append(emptyState("No announcements right now."));
    return;
  }
  const when = latest.publish_at || latest.created_at;
  const { day, month } = dayAndMonth(when);
  const preview = latest.body.length > 160 ? latest.body.slice(0, 157) + "…" : latest.body;
  box.append(
    el("div", { class: "notice-feature" },
      el("div", { class: "notice-date" }, el("b", { text: day }), el("span", { text: month })),
      el("div", {},
        el("span", { class: "notice-type", text: ANNOUNCEMENT_CATEGORIES[latest.category] || "ANNOUNCEMENT" }),
        el("b", { text: latest.title }),
        el("p", { text: preview }))),
    el("div", { class: "notice-footer" },
      el("span", { class: "status-dot" }), "Posted by Barangay Office ",
      el("button", { class: "text-link", type: "button", text: "Read all announcements →", onClick: openBulletin })));
}

export function openBulletin() {
  if (app.announcements.length === 0) return;
  openModal("Community bulletin", app.announcements.map(a => el("article", { class: "bulletin-item" },
    el("span", { class: "notice-type", text: `${ANNOUNCEMENT_CATEGORIES[a.category] || "ANNOUNCEMENT"} · ${formatDateLong((a.publish_at || a.created_at).slice(0, 10))}` }),
    el("h4", { text: a.title }),
    el("p", { class: "preline", text: a.body }))));
}

registerRenderer(render);
document.getElementById("statNoticesCard").addEventListener("click", openBulletin);
