// Admin: office hours and appointment rules.
import { el, clear, emptyState, field, setError } from "../dom.js";
import * as api from "../staffData.js";
import { onViewShown, toast } from "../shell.js";
import { submitWith } from "./ui.js";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hhmm = (t) => (t ? String(t).slice(0, 5) : "");

async function load() {
  const body = document.getElementById("settingsBody");
  clear(body); body.append(emptyState("Loading…"));
  let data;
  try { data = await api.getSchedule(); } catch (e) { clear(body); body.append(emptyState(e.message)); return; }
  clear(body);

  // ----- weekly hours -----
  const rows = data.hours.map(h => {
    const open = el("input", { type: "checkbox", checked: h.is_open, "aria-label": `${DAYS[h.weekday]} is open` });
    const t = (value, label) => el("input", { type: "time", value: hhmm(value), "aria-label": `${DAYS[h.weekday]} ${label}` });
    const ctl = { open, from: t(h.open_time, "opens"), to: t(h.close_time, "closes"), bs: t(h.break_start, "break starts"), be: t(h.break_end, "break ends") };
    return { h, ctl, node: el("tr", {}, el("td", { "data-label": "Day" }, el("b", { text: DAYS[h.weekday] })), el("td", { "data-label": "Open" }, open),
      el("td", { "data-label": "Opens" }, ctl.from), el("td", { "data-label": "Closes" }, ctl.to), el("td", { "data-label": "Break from" }, ctl.bs), el("td", { "data-label": "Break to" }, ctl.be)) };
  });
  const hoursError = el("p", { class: "form-error", role: "alert", hidden: true });
  const saveHours = el("button", { class: "btn btn-dark", type: "button", text: "Save weekly hours" });
  saveHours.addEventListener("click", async () => {
    for (const { h, ctl } of rows) {
      if (ctl.open.checked && (!ctl.from.value || !ctl.to.value || ctl.to.value <= ctl.from.value)) return setError(hoursError, `${DAYS[h.weekday]}: the closing time must be after the opening time.`);
      if (!!ctl.bs.value !== !!ctl.be.value) return setError(hoursError, `${DAYS[h.weekday]}: set both break times, or leave both empty.`);
      if (ctl.bs.value && (ctl.be.value <= ctl.bs.value || ctl.bs.value < ctl.from.value || ctl.be.value > ctl.to.value)) return setError(hoursError, `${DAYS[h.weekday]}: the break must fall within opening hours.`);
    }
    const ok = await submitWith(saveHours, "Saving…", hoursError, async () => {
      for (const { h, ctl } of rows) {
        await api.saveHours(h.weekday, { is_open: ctl.open.checked, open_time: ctl.from.value || "08:00", close_time: ctl.to.value || "17:00",
          break_start: ctl.bs.value || null, break_end: ctl.be.value || null });
      }
    });
    if (ok) toast("Residents will see the new hours when they book.", "Office hours saved");
  });

  // ----- appointment rules -----
  const s = data.settings;
  const num = (id, value, min, max) => el("input", { id, type: "number", min, max, step: "1", value });
  const slot = el("select", { id: "st-slot" }, [15, 20, 30, 60].map(m => el("option", { value: m, text: `${m} minutes`, selected: m === s.slot_minutes })));
  const per = num("st-per", s.max_per_slot, 1, 20), adv = num("st-adv", s.max_advance_days, 1, 120);
  const notice = num("st-notice", s.min_notice_hours, 0, 72), maxActive = num("st-active", s.max_active_per_user, 1, 10);
  const rulesError = el("p", { class: "form-error", role: "alert", hidden: true });
  const saveRules = el("button", { class: "btn btn-dark", type: "button", text: "Save appointment rules" });
  saveRules.addEventListener("click", async () => {
    const vals = { slot_minutes: Number(slot.value), max_per_slot: Number(per.value), max_advance_days: Number(adv.value), min_notice_hours: Number(notice.value), max_active_per_user: Number(maxActive.value) };
    const bad = [["max_per_slot", 1, 20, "Bookings per time slot"], ["max_advance_days", 1, 120, "Days ahead"], ["min_notice_hours", 0, 72, "Notice hours"], ["max_active_per_user", 1, 10, "Upcoming bookings per resident"]]
      .find(([k, lo, hi]) => !Number.isInteger(vals[k]) || vals[k] < lo || vals[k] > hi);
    if (bad) return setError(rulesError, `${bad[3]} must be a whole number from ${bad[1]} to ${bad[2]}.`);
    const ok = await submitWith(saveRules, "Saving…", rulesError, () => api.saveSettings(vals));
    if (ok) toast("The new rules apply to future bookings.", "Rules saved");
  });

  body.append(
    el("div", { class: "panel-head" }, el("div", {}, el("span", { class: "eyebrow", text: "WEEKLY HOURS" }), el("h3", { text: "When the office is open" }))),
    el("div", { class: "table-scroll" }, el("table", { class: "data-table" },
      el("thead", {}, el("tr", {}, ["Day", "Open", "Opens", "Closes", "Break from", "Break to"].map(h => el("th", { scope: "col", text: h })))),
      el("tbody", {}, rows.map(r => r.node)))),
    hoursError, el("div", { class: "inline-actions" }, saveHours),
    el("div", { class: "panel-head", style: "margin-top:28px" }, el("div", {}, el("span", { class: "eyebrow", text: "BOOKING RULES" }), el("h3", { text: "Appointment rules" }))),
    el("div", { class: "form-row" },
      field("Length of each time slot", slot), field("Bookings allowed per slot", per, "How many service desks work at the same time"),
      field("Days ahead residents can book", adv), field("Minimum notice (hours)", notice),
      field("Upcoming bookings per resident", maxActive)),
    rulesError, el("div", { class: "inline-actions" }, saveRules),
    el("p", { class: "small-muted", text: "Changing the slot length does not move bookings that already exist." }));
}

onViewShown(name => { if (name === "s-settings") load(); });
