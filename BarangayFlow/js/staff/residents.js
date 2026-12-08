// Staff: resident records (search, add, edit, households, CSV export).
import { el, clear, emptyState, pill, dataTable, field, setError, askConfirm } from "../dom.js";
import * as api from "../staffData.js";
import { formatDateShort, manilaParts } from "../schedule.js";
import { openModal, closeModal, onViewShown, toast } from "../shell.js";
import { toCsv, downloadText } from "../csv.js";
import { normalizeName } from "../validators.js";
import { listName, submitWith } from "./ui.js";

const PHONE = /^(\+63|0)9[0-9]{9}$/;                    // same rule as the database
const STATUS_LABELS = { active: "Active", transferred: "Transferred", deceased: "Deceased", inactive: "Inactive" };
const state = { search: "", status: "", page: 0, total: 0 };
let searchTimer;

async function load() {
  const list = document.getElementById("resList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    const { rows, total } = await api.listResidents(state);
    state.total = total;
    clear(list);
    list.append(dataTable([
      { label: "Name", cell: r => [el("b", { text: listName(r) }), el("small", { text: r.contact_number || "No contact number" })] },
      { label: "Birthdate", cell: r => formatDateShort(r.birthdate) },
      { label: "Address", cell: r => [r.street_address, el("small", { text: r.purok })] },
      { label: "Status", cell: r => pill(STATUS_LABELS[r.status], r.status === "active" ? "pill-ready" : "pill-muted") },
      { label: "Account", cell: r => r.profile_id ? "Linked" : "Not linked" },
      { label: "", cell: r => el("button", { class: "btn btn-light btn-small", type: "button", text: "Edit", onClick: () => openForm(r) }) }
    ], rows, state.search || state.status ? "No residents match your search." : "No resident records yet. Add the first one."));
    renderPager();
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

function renderPager() {
  const pager = document.getElementById("resPager");
  clear(pager);
  if (state.total === 0) return;
  const from = state.page * api.PAGE_SIZE + 1;
  const to = Math.min(state.total, (state.page + 1) * api.PAGE_SIZE);
  pager.append(el("span", { text: `Showing ${from}–${to} of ${state.total}` }),
    el("div", { class: "inline-actions" },
      el("button", { class: "btn btn-light btn-small", type: "button", text: "← Previous", disabled: state.page === 0, onClick: () => { state.page--; load(); } }),
      el("button", { class: "btn btn-light btn-small", type: "button", text: "Next →", disabled: to >= state.total, onClick: () => { state.page++; load(); } })));
}

// ---------- Add / edit ----------
async function openForm(resident) {
  const editing = Boolean(resident);
  const r = resident || {};
  const input = (id, type = "text", value = "", extra = {}) => el("input", { id, type, value: value ?? "", ...extra });
  const select = (id, options, value) => el("select", { id }, options.map(([v, l]) => el("option", { value: v, text: l, selected: v === value })));

  const inputs = {
    first: input("rf-first", "text", r.first_name, { maxlength: "60", required: true }),
    middle: input("rf-middle", "text", r.middle_name, { maxlength: "60" }),
    last: input("rf-last", "text", r.last_name, { maxlength: "60", required: true }),
    suffix: input("rf-suffix", "text", r.suffix, { maxlength: "10" }),
    birth: input("rf-birth", "date", r.birthdate, { max: manilaParts().dateStr, min: "1900-01-01", required: true }),
    sex: select("rf-sex", [["", "Select"], ["male", "Male"], ["female", "Female"]], r.sex || ""),
    civil: select("rf-civil", [["", "Select"], ["single", "Single"], ["married", "Married"], ["widowed", "Widowed"], ["separated", "Separated"]], r.civil_status || ""),
    contact: input("rf-contact", "tel", r.contact_number, { inputmode: "tel", placeholder: "09123456789" }),
    occupation: input("rf-occ", "text", r.occupation, { maxlength: "80" }),
    purok: input("rf-purok", "text", r.purok, { maxlength: "60", required: true }),
    street: input("rf-street", "text", r.street_address, { maxlength: "200", required: true }),
    since: input("rf-since", "date", r.residency_since, { max: manilaParts().dateStr }),
    status: select("rf-status", Object.entries(STATUS_LABELS), r.status || "active"),
    household: el("select", { id: "rf-household" }, el("option", { value: "", text: "No household" })),
    head: el("input", { id: "rf-head", type: "checkbox", checked: Boolean(r.is_household_head) })
  };
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const save = el("button", { class: "btn btn-dark", type: "submit", text: editing ? "Save changes" : "Add resident" });

  api.listHouseholds().then(list => {
    list.forEach(h => inputs.household.append(el("option", { value: h.id, text: `${h.household_no ? h.household_no + " · " : ""}${h.street_address}, ${h.purok}`, selected: h.id === r.household_id })));
  }).catch(() => {});

  const form = el("form", { novalidate: true },
    el("div", { class: "form-row" },
      field("First name", inputs.first), field("Middle name", inputs.middle),
      field("Last name", inputs.last), field("Suffix (Jr., III…)", inputs.suffix),
      field("Birthdate", inputs.birth), field("Sex", inputs.sex),
      field("Civil status", inputs.civil), field("Mobile number", inputs.contact, "Optional"),
      field("Occupation", inputs.occupation, "Optional"), field("Resident since", inputs.since, "Optional"),
      field("Purok", inputs.purok), field("Street address", inputs.street),
      field("Status", inputs.status), field("Household", inputs.household)),
    el("label", { class: "check-line" }, inputs.head, "Head of the household"),
    error, el("div", { class: "inline-actions" }, save));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const v = k => inputs[k].value.trim();
    const phone = v("contact").replace(/[\s-]/g, "");
    const problem =
      !v("first") ? "Enter the first name." : !v("last") ? "Enter the last name." :
      !v("birth") ? "Enter the birthdate." : !v("sex") ? "Choose the sex." : !v("civil") ? "Choose the civil status." :
      !v("purok") ? "Enter the purok." : v("street").length < 3 ? "Enter the street address." :
      phone && !PHONE.test(phone) ? "Enter a Philippine mobile number like 09123456789." : "";
    if (problem) return setError(error, problem);

    const fields = {
      first_name: normalizeName(v("first")), middle_name: normalizeName(v("middle")) || null,
      last_name: normalizeName(v("last")), suffix: v("suffix") || null,
      birthdate: v("birth"), sex: v("sex"), civil_status: v("civil"),
      contact_number: phone || null, occupation: v("occupation") || null,
      purok: v("purok"), street_address: v("street"), residency_since: v("since") || null,
      status: v("status"), household_id: v("household") || null, is_household_head: inputs.head.checked
    };
    const ok = await submitWith(save, "Saving…", error, () => api.saveResident(resident ? resident.id : null, fields));
    if (ok) { closeModal(); toast(`${listName(fields)} was ${editing ? "updated" : "added"}.`, "Saved"); load(); }
  });

  openModal(editing ? "Edit resident" : "Add resident", form);
  inputs.first.focus();
}

function openHouseholdForm() {
  const no = el("input", { id: "hh-no", maxlength: "30", placeholder: "Optional, e.g. HH-0012" });
  const purok = el("input", { id: "hh-purok", maxlength: "60", required: true });
  const street = el("input", { id: "hh-street", maxlength: "200", required: true });
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const save = el("button", { class: "btn btn-dark", type: "submit", text: "Add household" });
  const form = el("form", { novalidate: true }, field("Household number", no), field("Purok", purok), field("Street address", street), error, el("div", { class: "inline-actions" }, save));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!purok.value.trim()) return setError(error, "Enter the purok.");
    if (street.value.trim().length < 3) return setError(error, "Enter the street address.");
    const ok = await submitWith(save, "Saving…", error, () => api.createHousehold({
      household_no: no.value.trim() || null, purok: purok.value.trim(), street_address: street.value.trim() }));
    if (ok) { closeModal(); toast("Household added. You can now pick it when editing a resident.", "Saved"); }
  });
  openModal("Add household", form);
  no.focus();
}

// ---------- Export ----------
const EXPORT_COLUMNS = [
  { label: "Last name", value: r => r.last_name }, { label: "First name", value: r => r.first_name },
  { label: "Middle name", value: r => r.middle_name }, { label: "Suffix", value: r => r.suffix },
  { label: "Birthdate", value: r => r.birthdate }, { label: "Sex", value: r => r.sex },
  { label: "Civil status", value: r => r.civil_status }, { label: "Mobile number", value: r => r.contact_number },
  { label: "Occupation", value: r => r.occupation }, { label: "Purok", value: r => r.purok },
  { label: "Street address", value: r => r.street_address }, { label: "Resident since", value: r => r.residency_since },
  { label: "Status", value: r => r.status }
];

function openExport() {
  const holder = el("div", {});
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const go = el("button", { class: "btn btn-dark", type: "button", text: "Download CSV" });
  go.addEventListener("click", async () => {
    const ok = await submitWith(go, "Preparing…", error, async () => {
      const rows = await api.listAllResidentsForExport();
      await api.logEvent("resident.export", rows.length);                   // recorded in the activity log first
      downloadText(`residents-${manilaParts().dateStr}.csv`, toCsv(EXPORT_COLUMNS, rows));
      toast(`${rows.length} resident record(s) exported.`, "Export ready");
    });
    if (ok) closeModal();
  });
  holder.append(el("p", { text: "This file contains personal information about residents. Download it only for an authorized purpose, store it securely and delete it when no longer needed. The export is recorded in the activity log." }),
    error, el("div", { class: "inline-actions" }, go));
  openModal("Export resident records", holder);
}

document.getElementById("resSearch").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.search = e.target.value; state.page = 0; load(); }, 300);
});
document.getElementById("resStatus").addEventListener("change", (e) => { state.status = e.target.value; state.page = 0; load(); });
document.getElementById("resAdd").addEventListener("click", () => openForm(null));
document.getElementById("resHousehold").addEventListener("click", openHouseholdForm);
document.getElementById("resExport").addEventListener("click", openExport);
onViewShown(name => { if (name === "s-residents") load(); });
