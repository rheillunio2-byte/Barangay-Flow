// "Document services": the service cards and the request form.
import { app, registerRenderer } from "./app.js";
import { el, clear, emptyState, setError, withBusy } from "../dom.js";
import * as api from "../data.js";
import { formatPeso } from "../labels.js";
import { checkFile } from "../files.js";
import { showView, toast } from "../shell.js";
import { loadRequests } from "./loaders.js";

const ICON_CLASSES = ["", "peach-icon", "blue-icon", "gold-icon"];
const form = document.getElementById("documentForm");
const typeSelect = document.getElementById("documentType");
const errorBox = document.getElementById("documentError");

function selectType(id) {
  typeSelect.value = id;
  document.getElementById("requestFormPanel").scrollIntoView({ block: "center" });
  document.getElementById("documentPurpose").focus();
}

function render() {
  const grid = document.getElementById("serviceGrid");
  clear(grid);
  if (app.docTypes.length === 0) grid.append(emptyState("No document services are available right now."));
  app.docTypes.forEach((t, i) => {
    grid.append(el("article", { class: "service-card" + (i === 0 ? " featured-service" : "") },
      el("div", { class: "service-top" },
        el("span", { class: "service-icon " + ICON_CLASSES[i % 4], "aria-hidden": "true" }, "▤"),
        el("span", { class: "service-time", text: `ABOUT ${t.processing_days} BUSINESS DAY${t.processing_days === 1 ? "" : "S"}` })),
      el("h3", { text: t.name }),
      el("p", { text: t.description || "" }),
      el("div", { class: "service-meta" },
        el("span", {}, "Processing fee ", el("b", { text: formatPeso(t.fee) })),
        el("button", { type: "button", text: "Request now ↗", onClick: () => selectType(t.id) }))));
  });

  // Keep the chosen option when the list refreshes.
  const chosen = typeSelect.value;
  typeSelect.replaceChildren(el("option", { value: "", text: "Select document" }),
    ...app.docTypes.map(t => el("option", { value: t.id, text: t.name })));
  typeSelect.value = chosen;

  const linked = Boolean(app.resident);
  document.getElementById("documentNotice").hidden = linked;
  form.querySelectorAll("input, select, button").forEach(c => { c.disabled = !linked; });
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setError(errorBox, "");
  const purpose = document.getElementById("documentPurpose").value.trim();
  const file = document.getElementById("documentFile").files[0];

  if (!typeSelect.value) return setError(errorBox, "Choose the document you need.");
  if (purpose.length < 3) return setError(errorBox, "Enter the purpose of your request (at least 3 characters).");
  if (!document.getElementById("documentConsent").checked) return setError(errorBox, "Please confirm that your information is accurate.");

  if (file) {                                    // check the file BEFORE creating the request
    try { await checkFile(file); } catch (e) { return setError(errorBox, e.message); }
  }

  await withBusy(document.getElementById("documentSubmit"), "Submitting…", async () => {
    try {
      const created = await api.createRequest({
        residentId: app.resident.id, documentTypeId: typeSelect.value, purpose,
        pickup: document.getElementById("documentPickup").value
      });
      let extra = "";
      if (file) {
        try { await api.uploadAttachment(app.profile.id, { requestId: created.id }, file); }
        catch (e) { extra = ` Your supporting file could not be attached (${e.message}).`; }
      }
      form.reset();
      await loadRequests();
      toast(`Reference ${created.reference_no}. We will update you when it is reviewed.${extra}`, "Request submitted");
      showView("requests");
    } catch (e) {
      setError(errorBox, e.message);
    }
  });
});

registerRenderer(render);
