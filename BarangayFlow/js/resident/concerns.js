// "Report a concern": private reports with optional photo or PDF, and follow-up notes.
import { app, registerRenderer } from "./app.js";
import { el, clear, emptyState, pill, setError, withBusy, formatBytes } from "../dom.js";
import * as api from "../data.js";
import { CONCERN_STATUS, CONCERN_CATEGORIES } from "../labels.js";
import { checkFile } from "../files.js";
import { formatDateShort, formatDateTime } from "../schedule.js";
import { openModal, toast, detailList } from "../shell.js";
import { loadConcerns } from "./loaders.js";

const form = document.getElementById("concernForm");
const errorBox = document.getElementById("concernError");
const categorySelect = document.getElementById("concernCategory");

categorySelect.replaceChildren(el("option", { value: "", text: "Choose a category" }),
  ...Object.entries(CONCERN_CATEGORIES).map(([value, label]) => el("option", { value, text: label })));

function render() {
  const list = document.getElementById("concernList");
  clear(list);
  if (app.concerns.length === 0) {
    list.append(emptyState("You have not submitted any concerns yet. Only you and authorized barangay staff can see your reports."));
    return;
  }
  app.concerns.forEach(c => {
    const status = CONCERN_STATUS[c.status];
    list.append(el("div", { class: "request-row" },
      el("div", { class: "doc-icon peach", "aria-hidden": "true" }, "⚑"),
      el("div", { class: "request-main" },
        el("b", { text: CONCERN_CATEGORIES[c.category] }),
        el("small", { text: `${c.reference_no} · ${formatDateShort(c.created_at)} · ${c.location}` })),
      pill(status.label, status.pill),
      el("button", { class: "row-more", type: "button", "aria-label": `View concern ${c.reference_no}`, text: "···", onClick: () => openDetails(c) })));
  });
}

async function openDetails(c) {
  const status = CONCERN_STATUS[c.status];
  const notes = el("div", {}, emptyState("Loading updates…"));
  const files = el("div", {});
  const followUp = el("div", {});

  openModal(CONCERN_CATEGORIES[c.category],
    detailList([
      ["Reference", c.reference_no],
      ["Status", pill(status.label, status.pill)],
      ["Submitted", formatDateTime(c.created_at)],
      ["Location", c.location],
      ["Your report", el("span", { class: "preline", text: c.description })],
      ["Outcome", c.resolution_notes]
    ]),
    files,
    el("h4", { class: "modal-sub", text: "Updates" }), notes, followUp);

  async function loadNotes() {
    try {
      const rows = await api.listConcernNotes(c.id);
      clear(notes);
      if (rows.length === 0) notes.append(emptyState("No updates yet. We will notify you when the barangay responds."));
      else notes.append(el("ol", { class: "timeline" }, rows.map(n => el("li", {},
        el("b", { text: n.author_id === app.profile.id ? "You" : "Barangay office" }),
        el("small", { text: formatDateTime(n.created_at) }),
        el("p", { class: "preline", text: n.note })))));
    } catch (e) { clear(notes); notes.append(emptyState(e.message)); }
  }
  loadNotes();

  api.listAttachments({ concernId: c.id }).then(list => {
    if (!list.length) return;
    files.append(el("h4", { class: "modal-sub", text: "Your attachments" }),
      ...list.map(f => el("button", {
        class: "file-link", type: "button", text: `${f.file_name} (${formatBytes(f.size_bytes)})`,
        onClick: async () => { try { window.open(await api.getAttachmentLink(f.storage_path), "_blank", "noopener"); } catch (err) { toast(err.message, "Could not open file"); } }
      })));
  }).catch(() => {});

  if (!["resolved", "dismissed"].includes(c.status)) {
    const box = el("textarea", { rows: "3", maxlength: "1000", "aria-label": "Add a follow-up note", placeholder: "Add more information or a follow-up…" });
    const error = el("p", { class: "form-error", role: "alert", hidden: true });
    const send = el("button", { class: "btn btn-dark", type: "button", text: "Send note" });
    send.addEventListener("click", async () => {
      setError(error, "");
      const note = box.value.trim();
      if (!note) return setError(error, "Write a note first.");
      await withBusy(send, "Sending…", async () => {
        try { await api.addConcernNote(c.id, note); box.value = ""; await loadNotes(); toast("Your note was sent to the barangay office.", "Note sent"); }
        catch (e) { setError(error, e.message); }
      });
    });
    followUp.append(el("label", { class: "field full" }, "Follow-up note", box), error, send);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setError(errorBox, "");
  const category = categorySelect.value;
  const location = document.getElementById("concernLocation").value.trim();
  const description = document.getElementById("concernDescription").value.trim();
  const file = document.getElementById("concernFile").files[0];

  if (!category) return setError(errorBox, "Choose a category.");
  if (location.length < 3) return setError(errorBox, "Enter the location (at least 3 characters).");
  if (description.length < 10) return setError(errorBox, "Please describe the concern in at least 10 characters.");
  if (file) { try { await checkFile(file); } catch (e) { return setError(errorBox, e.message); } }

  await withBusy(document.getElementById("concernSubmit"), "Submitting…", async () => {
    try {
      const created = await api.createConcern({ category, location, description });
      let extra = "";
      if (file) {
        try { await api.uploadAttachment(app.profile.id, { concernId: created.id }, file); }
        catch (e) { extra = ` Your report was received, but the attachment could not be added (${e.message}).`; }
      }
      form.reset();
      await loadConcerns();
      toast(`Your reference is ${created.reference_no}. Keep it for follow-ups.${extra}`, "Concern submitted");
      document.getElementById("concernListPanel").scrollIntoView({ block: "start" });
    } catch (e) {
      setError(errorBox, e.message);
    }
  });
});

registerRenderer(render);
