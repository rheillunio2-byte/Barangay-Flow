// "Appointments": real availability, booking and cancellation.
import { app, registerRenderer } from "./app.js";
import { el, clear, emptyState, pill, setError, withBusy, askConfirm } from "../dom.js";
import * as api from "../data.js";
import { APPOINTMENT_STATUS } from "../labels.js";
import {
  formatTime12, formatDateLong, dayAndMonth, bookingRange, closedReason,
  describeOfficeHours, isOfficeOpen, isUpcoming
} from "../schedule.js";
import { toast } from "../shell.js";
import { loadAppointments } from "./loaders.js";

const form = document.getElementById("appointmentForm");
const serviceSelect = document.getElementById("apptService");
const dateInput = document.getElementById("appointmentDate");
const slotSelect = document.getElementById("apptSlot");
const hint = document.getElementById("apptHint");
const errorBox = document.getElementById("apptError");
let slotRequest = 0;            // lets us ignore slow answers for a date the user already changed

function renderConfig() {
  const cfg = app.config;
  if (!cfg) return;

  const chosen = serviceSelect.value;
  serviceSelect.replaceChildren(el("option", { value: "", text: "Select a service" }),
    ...cfg.services.map(s => el("option", { value: s.id, text: s.name })));
  serviceSelect.value = chosen;

  if (cfg.settings) {
    const { min, max } = bookingRange(cfg.settings.max_advance_days);
    dateInput.min = min; dateInput.max = max;
  }
  const { hoursText, breakText } = describeOfficeHours(cfg.hours);
  document.getElementById("officeHoursText").textContent = hoursText;
  document.getElementById("officeBreakText").textContent = breakText || "—";
  updateOfficeStatus();
}

function updateOfficeStatus() {
  if (!app.config) return;
  const open = isOfficeOpen(app.config.hours, app.config.closures);
  document.getElementById("officeStatusText").textContent = open ? "Open" : "Closed";
  document.getElementById("officeStatus").classList.toggle("closed", !open);
}

async function loadSlots() {
  const date = dateInput.value;
  const ticket = ++slotRequest;
  slotSelect.replaceChildren(el("option", { value: "", text: "Choose a time" }));
  slotSelect.disabled = true;
  hint.textContent = "";
  if (!date || !app.config) return;

  const reason = closedReason(date, app.config.hours, app.config.closures);
  if (reason) { hint.textContent = reason; return; }

  hint.textContent = "Checking available times…";
  try {
    const slots = await api.getSlots(date);
    if (ticket !== slotRequest) return;
    if (slots.length === 0) { hint.textContent = "No times are available on that date. Please choose another day."; return; }
    slots.forEach(s => slotSelect.append(el("option", {
      value: s.slot_start, disabled: s.remaining < 1,
      text: s.remaining < 1 ? `${formatTime12(s.slot_start)} (full)` : `${formatTime12(s.slot_start)} (${s.remaining} left)`
    })));
    slotSelect.disabled = false;
    hint.textContent = slots.some(s => s.remaining > 0) ? "" : "All times on that date are full. Please choose another day.";
  } catch (e) {
    if (ticket === slotRequest) hint.textContent = e.message;
  }
}

function renderList() {
  const list = document.getElementById("apptList");
  clear(list);
  if (app.appointments.length === 0) {
    list.append(emptyState("You have no appointments yet."));
    return;
  }
  // Upcoming first (soonest on top), then past or closed ones (newest on top).
  const live = a => ["pending", "confirmed"].includes(a.status) && isUpcoming(a.appointment_date, a.start_time);
  const sorted = [...app.appointments].sort((a, b) => {
    if (live(a) !== live(b)) return live(a) ? -1 : 1;
    const keyA = a.appointment_date + a.start_time, keyB = b.appointment_date + b.start_time;
    return live(a) ? keyA.localeCompare(keyB) : keyB.localeCompare(keyA);
  });

  sorted.forEach(a => {
    const status = APPOINTMENT_STATUS[a.status];
    const { day, month } = dayAndMonth(a.appointment_date);
    const actions = el("div", { class: "appt-actions" });
    if (live(a)) {
      actions.append(el("button", {
        class: "btn btn-light", type: "button", text: "Cancel appointment",
        onClick: () => askConfirm(actions, {
          message: "Cancel this appointment?", confirmText: "Yes, cancel", cancelText: "Keep it",
          onConfirm: async () => {
            try { await api.cancelAppointment(a.id); toast(`${a.reference_no} was cancelled.`, "Appointment cancelled"); await loadAppointments(); }
            catch (e) { toast(e.message, "Could not cancel"); throw e; }
          }
        })
      }));
    }
    list.append(el("div", { class: "appointment-summary" },
      el("div", { class: "calendar-tile" }, el("b", { text: day }), el("span", { text: month })),
      el("div", {},
        el("b", { text: a.appointment_services.name }),
        el("small", { text: `${formatDateLong(a.appointment_date)} · ${formatTime12(a.start_time)} – ${formatTime12(a.end_time)}` }),
        a.staff_remarks ? el("small", { class: "remark", text: "Barangay note: " + a.staff_remarks }) : null,
        actions),
      el("div", { class: "appt-side" }, pill(status.label, status.pill), el("span", { class: "appointment-ref", text: a.reference_no }))));
  });
}

dateInput.addEventListener("change", loadSlots);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setError(errorBox, "");
  if (!serviceSelect.value) return setError(errorBox, "Choose a service.");
  if (!dateInput.value) return setError(errorBox, "Choose a date.");
  if (!slotSelect.value) return setError(errorBox, "Choose an available time.");

  await withBusy(document.getElementById("apptSubmit"), "Booking…", async () => {
    try {
      const created = await api.bookAppointment({
        serviceId: serviceSelect.value, date: dateInput.value, startTime: slotSelect.value,
        notes: document.getElementById("apptNotes").value.trim()
      });
      form.reset();
      slotSelect.replaceChildren(el("option", { value: "", text: "Choose a time" }));
      slotSelect.disabled = true;
      hint.textContent = "";
      await loadAppointments();
      toast(`${created.reference_no}. The barangay office will confirm your appointment.`, "Appointment requested");
    } catch (e) {
      setError(errorBox, e.message);
      loadSlots();                                  // the slot may have just been taken; refresh the list
    }
  });
});

registerRenderer(() => { renderConfig(); renderList(); });
setInterval(updateOfficeStatus, 60 * 1000);
