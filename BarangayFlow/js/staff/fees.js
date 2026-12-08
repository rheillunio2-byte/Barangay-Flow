// Treasurer: set the fee for each document. A fee change affects new requests only,
// because each request keeps the fee it was submitted with.
import { el, clear, emptyState, pill, dataTable, setError } from "../dom.js";
import * as api from "../staffData.js";
import { toCents, formatMoney } from "../finance.js";
import { onViewShown, toast } from "../shell.js";
import { submitWith } from "./ui.js";

async function load() {
  const list = document.getElementById("feeList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    const rows = await api.listAllDocTypes();
    clear(list);
    list.append(dataTable([
      { label: "Document", cell: t => [el("b", { text: t.name }), el("small", { text: t.is_active ? "Available to residents" : "Hidden from residents" })] },
      { label: "Current fee", cell: t => t.fee > 0 ? formatMoney(toCents(t.fee)) : "No fee" },
      { label: "New fee (₱)", cell: t => feeForm(t) }
    ], rows, "No document services yet."));
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

function feeForm(t) {
  const input = el("input", { type: "number", min: "0", step: "0.01", inputmode: "decimal", value: Number(t.fee).toFixed(2), "aria-label": `New fee for ${t.name}` });
  const save = el("button", { class: "btn btn-dark btn-small", type: "submit", text: "Save fee" });
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const form = el("form", { class: "inline-actions", novalidate: true }, input, save, error);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(text) || toCents(text) >= 100000000) return setError(error, "Enter a fee like 50 or 50.00.");
    if (toCents(text) === toCents(t.fee)) return setError(error, "The fee has not changed.");
    const ok = await submitWith(save, "Saving…", error, () => api.saveFee(t.id, toCents(text) / 100));
    if (ok) { toast(`${t.name} now costs ${toCents(text) ? formatMoney(toCents(text)) : "nothing"} for new requests.`, "Fee saved"); load(); }
  });
  return form;
}

onViewShown(name => { if (name === "s-fees") load(); });
