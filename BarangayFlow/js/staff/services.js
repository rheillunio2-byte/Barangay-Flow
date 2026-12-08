// Staff: document services, fees and printable templates.
import { el, clear, emptyState, pill, dataTable, field, setError } from "../dom.js";
import * as api from "../staffData.js";
import { formatPeso } from "../labels.js";
import { formatDateLong, manilaParts } from "../schedule.js";
import { openModal, closeModal, onViewShown, toast } from "../shell.js";
import { fillTemplate, buildSheet } from "../print.js";
import { barangayName } from "../supabaseClient.js";
import { submitWith } from "./ui.js";

async function load() {
  const list = document.getElementById("svcList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    const rows = await api.listAllDocTypes();
    clear(list);
    list.append(dataTable([
      { label: "Service", cell: t => [el("b", { text: t.name }), el("small", { text: t.code })] },
      { label: "Fee", cell: t => formatPeso(t.fee) },
      { label: "Working days", cell: t => String(t.processing_days) },
      { label: "Status", cell: t => t.is_active ? pill("Available", "pill-ready") : pill("Hidden", "pill-muted") },
      { label: "", cell: t => el("button", { class: "btn btn-light btn-small", type: "button", text: "Edit", onClick: () => openForm(t) }) }
    ], rows, "No services yet."));
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

// t is the saved service (null for a new one). draft holds unsaved form values,
// so previewing and coming back keeps what was typed without turning a new service into an edit.
function openForm(t, draft = null) {
  const item = draft || t || {};
  const code = el("input", { id: "sv-code", maxlength: "40", value: item.code || "", disabled: Boolean(t), placeholder: "e.g. certificate_of_good_moral" });
  const name = el("input", { id: "sv-name", maxlength: "100", value: item.name || "" });
  const desc = el("input", { id: "sv-desc", maxlength: "300", value: item.description || "" });
  const fee = el("input", { id: "sv-fee", type: "number", min: "0", step: "0.01", value: item.fee ?? 0 });
  const days = el("input", { id: "sv-days", type: "number", min: "1", max: "30", step: "1", value: item.processing_days ?? 2 });
  const active = el("input", { id: "sv-active", type: "checkbox", checked: item.is_active ?? true });
  const template = el("textarea", { id: "sv-template", rows: "9" });
  template.value = item.template_body || "";
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const save = el("button", { class: "btn btn-dark", type: "submit", text: t ? "Save changes" : "Add service" });
  const preview = el("button", { class: "btn btn-light", type: "button", text: "Preview with sample data" });

  const form = el("form", { novalidate: true },
    el("div", { class: "form-row" }, field("Code", code, t ? "Cannot be changed" : "Lowercase letters, numbers and underscores"), field("Name", name),
      field("Fee (₱)", fee), field("Working days to process", days)),
    field("Short description", desc),
    el("label", { class: "check-line" }, active, "Available to residents"),
    field("Certificate wording", template, "Placeholders: {{full_name}} {{address}} {{purpose}} {{date_issued}} {{reference_no}} {{barangay_name}}"),
    error, el("div", { class: "inline-actions" }, save, preview));

  preview.addEventListener("click", () => {
    const body = fillTemplate(template.value, { full_name: "JUAN A. DELA CRUZ", address: "123 Sample Street, Purok 1", purpose: "sample purpose",
      date_issued: formatDateLong(manilaParts().dateStr), reference_no: "BF-0000-0000", barangay_name: barangayName });
    const sheet = buildSheet({ title: name.value || "Certificate", body, barangayName });
    openModal("Preview (sample data)", el("div", { class: "print-preview" }, sheet),
      el("button", { class: "btn btn-light", type: "button", text: "Back to editing", onClick: () => openForm(t, { code: code.value, name: name.value, description: desc.value, fee: fee.value, processing_days: days.value, is_active: active.checked, template_body: template.value }) }));
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!t && !/^[a-z0-9_]{2,40}$/.test(code.value.trim())) return setError(error, "The code must be 2-40 lowercase letters, numbers or underscores.");
    if (name.value.trim().length < 3) return setError(error, "Enter the service name (at least 3 characters).");
    const feeValue = Number(fee.value), daysValue = Number(days.value);
    if (!(feeValue >= 0)) return setError(error, "The fee cannot be negative.");
    if (!Number.isInteger(daysValue) || daysValue < 1 || daysValue > 30) return setError(error, "Working days must be a whole number from 1 to 30.");
    const fields = { name: name.value.trim(), description: desc.value.trim() || null, fee: feeValue, processing_days: daysValue, is_active: active.checked, template_body: template.value };
    if (!t) fields.code = code.value.trim();
    const ok = await submitWith(save, "Saving…", error, () => api.saveDocType(t ? t.id : null, fields));
    if (ok) { closeModal(); toast(`${fields.name} was saved.`, "Service saved"); load(); }
  });
  openModal(t ? "Edit service" : "New service", form);
  name.focus();
}

document.getElementById("svcNew").addEventListener("click", () => openForm(null));
onViewShown(name => { if (name === "s-services") load(); });
