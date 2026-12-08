// Staff: confirm or decline bookings, mark visits done, and manage closed dates.
import { el, clear, emptyState, pill, dataTable, tabBar, askConfirm, setError } from "../dom.js";
import * as api from "../staffData.js";
import { APPOINTMENT_STATUS } from "../labels.js";
import { formatTime12, formatDateLong, isUpcoming, manilaParts } from "../schedule.js";
import { onViewShown, toast } from "../shell.js";
import { askRemark, submitWith } from "./ui.js";

let group = "pending";
const live = a => ["pending", "confirmed"].includes(a.status);

const FILTERS = {
  pending:  a => a.status === "pending",
  upcoming: a => live(a) && isUpcoming(a.appointment_date, a.start_time),
  past:     a => !(live(a) && isUpcoming(a.appointment_date, a.start_time)),
  all:      () => true
};

async function load() {
  const list = document.getElementById("apptList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    const rows = (await api.listAppointments()).filter(FILTERS[group]);
    if (group === "past") rows.reverse();
    clear(list);
    list.append(dataTable([
      { label: "Reference", cell: a => el("b", { text: a.reference_no }) },
      { label: "When", cell: a => [formatDateLong(a.appointment_date), el("small", { text: `${formatTime12(a.start_time)} – ${formatTime12(a.end_time)}` })] },
      { label: "Resident", cell: a => [el("b", { text: a.booker ? a.booker.full_name : "Resident" }), el("small", { text: a.notes || "" })] },
      { label: "Service", cell: a => a.appointment_services.name },
      { label: "Status", cell: a => pill(APPOINTMENT_STATUS[a.status].label, APPOINTMENT_STATUS[a.status].pill) },
      { label: "", cell: actionsFor }
    ], rows, "No appointments in this group."));
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

function actionsFor(a) {
  const box = el("div", { class: "row-actions" });
  const set = async (status, remark) => {
    try { await api.updateAppointment(a.id, remark ? { status, staff_remarks: remark } : { status }); toast(`${a.reference_no} is now ${APPOINTMENT_STATUS[status].label.toLowerCase()}.`, "Appointment updated"); load(); }
    catch (e) { toast(e.message, "Could not update"); throw e; }
  };
  const btn = (text, cls, onClick) => el("button", { class: `btn ${cls} btn-small`, type: "button", text, onClick });
  const cancel = () => btn("Cancel", "btn-light", () => askConfirm(box, { message: "Cancel this appointment?", confirmText: "Yes, cancel", onConfirm: () => set("cancelled") }));

  if (a.status === "pending") {
    box.append(btn("Confirm", "btn-dark", () => set("confirmed").catch(() => {})),
      btn("Decline…", "btn-light", async () => {
        const remark = await askRemark({ title: "Decline appointment", label: "Reason (the resident will read this)", required: true, confirmText: "Decline" });
        if (remark) set("declined", remark).catch(() => {});
      }), cancel());
  } else if (a.status === "confirmed") {
    const past = !isUpcoming(a.appointment_date, a.start_time);
    box.append(btn("Completed", "btn-dark", () => set("completed").catch(() => {})), btn("No-show", "btn-light", () => set("no_show").catch(() => {})), cancel());
    if (!past) box.querySelectorAll("button:nth-child(-n+2)").forEach(b => { b.title = "Available once the appointment time has passed"; });
  }
  return box;
}

// ---------- Closures ----------
async function loadClosures() {
  const box = document.getElementById("closureList");
  clear(box);
  try {
    const rows = await api.listClosures();
    box.append(rows.length === 0 ? emptyState("No closed dates. The office follows its weekly schedule.") :
      dataTable([
        { label: "Date", cell: c => formatDateLong(c.closure_date) },
        { label: "Reason", cell: c => c.reason },
        { label: "", cell: c => { const cell = el("div", {}); cell.append(el("button", { class: "btn btn-light btn-small", type: "button", text: "Remove", onClick: () => askConfirm(cell, {
            message: "Remove this closure?", confirmText: "Yes, remove",
            onConfirm: async () => { try { await api.removeClosure(c.closure_date); loadClosures(); } catch (e) { toast(e.message, "Could not remove"); } } }) })); return cell; } }
      ], rows, ""));
  } catch (e) { box.append(emptyState(e.message)); }
}

document.getElementById("closureForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const date = document.getElementById("closureDate"), reason = document.getElementById("closureReason");
  const error = document.getElementById("closureError");
  if (!date.value) return setError(error, "Choose a date.");
  if (reason.value.trim().length < 3) return setError(error, "Enter a reason (at least 3 characters).");
  const ok = await submitWith(document.getElementById("closureAdd"), "Adding…", error, () => api.addClosure(date.value, reason.value.trim()));
  if (ok) { date.value = ""; reason.value = ""; toast("The office will show as closed on that date.", "Closure added"); loadClosures(); }
});

document.getElementById("apptTabs").append(tabBar([["pending", "To confirm"], ["upcoming", "Upcoming"], ["past", "Past or closed"], ["all", "All"]], group, key => { group = key; load(); }));
onViewShown(name => { if (name === "s-appointments") { load(); loadClosures(); } });
