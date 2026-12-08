// Staff: handle community concerns. Reports are confidential; residents see only
// the notes that are not marked internal.
import { el, clear, emptyState, pill, dataTable, tabBar, field, setError, formatBytes } from "../dom.js";
import * as api from "../staffData.js";
import { CONCERN_STATUS, CONCERN_CATEGORIES } from "../labels.js";
import { formatDateShort, formatDateTime } from "../schedule.js";
import { openModal, closeModal, onViewShown, toast, detailList } from "../shell.js";
import { submitWith } from "./ui.js";
import { myId, hasRole } from "./app.js";

const GROUPS = { open: ["submitted", "under_review", "in_progress"], closed: ["resolved", "dismissed"], all: null };
let group = "open";
let staffList = [];

function assignedText(c) {
  if (!c.assigned_to) return "Unassigned";
  if (c.assigned_to === myId()) return "You";
  const person = staffList.find(s => s.id === c.assigned_to);
  return person ? person.full_name : "Another staff member";
}

async function load() {
  const list = document.getElementById("conList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    if (hasRole("admin")) staffList = await api.listAssignableStaff().catch(() => []);
    const rows = await api.listConcerns(GROUPS[group]);
    clear(list);
    list.append(dataTable([
      { label: "Reference", cell: c => [el("b", { text: c.reference_no }), el("small", { text: formatDateShort(c.created_at) })] },
      { label: "Concern", cell: c => [el("b", { text: CONCERN_CATEGORIES[c.category] }), el("small", { text: c.location })] },
      { label: "Reported by", cell: c => c.submitter ? c.submitter.full_name : "Kept private" },
      { label: "Status", cell: c => pill(CONCERN_STATUS[c.status].label, CONCERN_STATUS[c.status].pill) },
      { label: "Assigned to", cell: assignedText },
      { label: "", cell: c => el("button", { class: "btn btn-light btn-small", type: "button", text: "Open", onClick: () => openConcern(c) }) }
    ], rows, "No concerns in this group."));
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

async function openConcern(c) {
  const notes = el("div", {}, emptyState("Loading…"));
  const files = el("div", {});
  const error = el("p", { class: "form-error", role: "alert", hidden: true });

  const statusSelect = el("select", { id: "cn-status" }, Object.entries(CONCERN_STATUS).map(([v, s]) => el("option", { value: v, text: s.label, selected: v === c.status })));
  const assignOptions = [["", "Unassigned"], [myId(), "Assign to me"]];
  if (hasRole("admin")) staffList.filter(s => s.id !== myId()).forEach(s => assignOptions.push([s.id, s.full_name]));
  if (c.assigned_to && !assignOptions.some(o => o[0] === c.assigned_to)) assignOptions.push([c.assigned_to, "Currently assigned"]);
  const assignSelect = el("select", { id: "cn-assign" }, assignOptions.map(([v, l]) => el("option", { value: v, text: l, selected: v === (c.assigned_to || "") })));
  const resolution = el("textarea", { id: "cn-resolution", rows: "3", maxlength: "1000" }, c.resolution_notes || "");
  resolution.value = c.resolution_notes || "";
  const save = el("button", { class: "btn btn-dark", type: "button", text: "Save changes" });

  const noteBox = el("textarea", { id: "cn-note", rows: "3", maxlength: "1000", "aria-label": "Add a note" });
  const internal = el("input", { type: "checkbox", id: "cn-internal" });
  const addNote = el("button", { class: "btn btn-light", type: "button", text: "Add note" });
  const noteError = el("p", { class: "form-error", role: "alert", hidden: true });

  async function loadNotes() {
    try {
      const rows = await api.listConcernNotesAll(c.id);
      clear(notes);
      notes.append(rows.length === 0 ? emptyState("No notes yet.") : el("ol", { class: "timeline" }, rows.map(n => el("li", {},
        el("b", { text: n.is_internal ? "Internal note" : (n.author_id === myId() ? "You (visible to resident)" : "Visible to resident") }),
        el("small", { text: formatDateTime(n.created_at) }), el("p", { class: "preline", text: n.note })))));
    } catch (e) { clear(notes); notes.append(emptyState(e.message)); }
  }

  openModal(`${CONCERN_CATEGORIES[c.category]} · ${c.reference_no}`,
    detailList([
      ["Reported by", c.submitter ? c.submitter.full_name : "Kept private"],
      ["Submitted", formatDateTime(c.created_at)],
      ["Location", c.location],
      ["Report", el("span", { class: "preline", text: c.description })]
    ]),
    files,
    el("h4", { class: "modal-sub", text: "Handling" }),
    el("div", { class: "form-row" }, field("Status", statusSelect), field("Assigned to", assignSelect)),
    field("Outcome (required when resolved; the resident can read this)", resolution),
    error, el("div", { class: "inline-actions" }, save),
    el("h4", { class: "modal-sub", text: "Notes" }), notes,
    field("Add a note", noteBox),
    el("label", { class: "check-line" }, internal, "Internal note (hidden from the resident)"),
    noteError, el("div", { class: "inline-actions" }, addNote));
  loadNotes();

  save.addEventListener("click", async () => {
    const patch = {};
    if (statusSelect.value !== c.status) patch.status = statusSelect.value;
    if ((assignSelect.value || null) !== (c.assigned_to || null)) patch.assigned_to = assignSelect.value || null;
    if (resolution.value.trim() !== (c.resolution_notes || "")) patch.resolution_notes = resolution.value.trim() || null;
    if (Object.keys(patch).length === 0) return setError(error, "Nothing has changed.");
    if (statusSelect.value === "resolved" && !resolution.value.trim()) return setError(error, "Write the outcome before marking the concern as resolved.");
    const ok = await submitWith(save, "Saving…", error, () => api.updateConcern(c.id, patch));
    if (ok) { closeModal(); toast(`${c.reference_no} was updated.`, "Concern updated"); load(); }
  });
  addNote.addEventListener("click", async () => {
    const text = noteBox.value.trim();
    if (!text) return setError(noteError, "Write a note first.");
    const ok = await submitWith(addNote, "Adding…", noteError, () => api.addConcernNote(c.id, text, internal.checked));
    if (ok) { noteBox.value = ""; loadNotes(); toast(internal.checked ? "Internal note saved." : "Note added. The resident will be notified.", "Note added"); }
  });

  api.listAttachments({ concernId: c.id }).then(list => {
    if (!list.length) return;
    files.append(el("h4", { class: "modal-sub", text: "Attachments" }), ...list.map(f => el("button", {
      class: "file-link", type: "button", text: `${f.file_name} (${formatBytes(f.size_bytes)})`,
      onClick: async () => { try { window.open(await api.getAttachmentLink(f.storage_path), "_blank", "noopener"); } catch (e) { toast(e.message, "Could not open file"); } }
    })));
  }).catch(() => {});
}

document.getElementById("conTabs").append(tabBar([["open", "Open"], ["closed", "Resolved or closed"], ["all", "All"]], group, key => { group = key; load(); }));
onViewShown(name => { if (name === "s-concerns") load(); });
