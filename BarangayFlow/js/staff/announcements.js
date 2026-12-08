// Staff: write and publish announcements. Officials can read them only.
import { el, clear, emptyState, pill, dataTable, field, setError, askConfirm } from "../dom.js";
import * as api from "../staffData.js";
import { ANNOUNCEMENT_CATEGORIES } from "../labels.js";
import { formatDateTime, fromManilaInput, toManilaInput } from "../schedule.js";
import { openModal, closeModal, onViewShown, toast } from "../shell.js";
import { submitWith } from "./ui.js";
import { hasRole } from "./app.js";

const canEdit = () => hasRole("admin", "secretary");

function statusPill(a) {
  const now = Date.now();
  if (a.status === "draft") return pill("Draft", "pill-muted");
  if (a.status === "archived") return pill("Archived", "pill-muted");
  if (a.publish_at && new Date(a.publish_at) > now) return pill("Scheduled", "pill-review");
  if (a.expires_at && new Date(a.expires_at) <= now) return pill("Expired", "pill-muted");
  return pill("Published", "pill-ready");
}

async function load() {
  document.getElementById("annNew").hidden = !canEdit();
  const list = document.getElementById("annList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    const rows = await api.listAnnouncements();
    clear(list);
    list.append(dataTable([
      { label: "Title", cell: a => [el("b", { text: a.title }), el("small", { text: (ANNOUNCEMENT_CATEGORIES[a.category] || "").toLowerCase() })] },
      { label: "Status", cell: statusPill },
      { label: "Shown from", cell: a => a.publish_at ? formatDateTime(a.publish_at) : "As soon as published" },
      { label: "Expires", cell: a => a.expires_at ? formatDateTime(a.expires_at) : "Never" },
      { label: "", cell: a => el("div", { class: "row-actions" },
          el("button", { class: "btn btn-light btn-small", type: "button", text: canEdit() ? "Edit" : "View", onClick: () => openForm(a) }),
          hasRole("admin") ? removeButton(a) : null) }
    ], rows, "No announcements yet."));
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

function removeButton(a) {
  const holder = el("span", {});
  holder.append(el("button", { class: "btn btn-light btn-small", type: "button", text: "Delete", onClick: () => askConfirm(holder, {
    message: "Delete this announcement permanently?", confirmText: "Yes, delete",
    onConfirm: async () => { try { await api.deleteAnnouncement(a.id); toast("Announcement deleted.", "Deleted"); load(); } catch (e) { toast(e.message, "Could not delete"); } }
  }) }));
  return holder;
}

function openForm(a) {
  const item = a || {};
  const editable = canEdit();
  const title = el("input", { id: "an-title", maxlength: "150", value: item.title || "", disabled: !editable });
  const body = el("textarea", { id: "an-body", rows: "7", maxlength: "5000", disabled: !editable });
  body.value = item.body || "";
  const category = el("select", { id: "an-cat", disabled: !editable }, Object.entries(ANNOUNCEMENT_CATEGORIES).map(([v, l]) => el("option", { value: v, text: l, selected: v === (item.category || "general") })));
  const status = el("select", { id: "an-status", disabled: !editable }, [["draft", "Draft (not visible)"], ["published", "Published"], ["archived", "Archived (hidden)"]].map(([v, l]) => el("option", { value: v, text: l, selected: v === (item.status || "draft") })));
  const from = el("input", { id: "an-from", type: "datetime-local", value: toManilaInput(item.publish_at), disabled: !editable });
  const until = el("input", { id: "an-until", type: "datetime-local", value: toManilaInput(item.expires_at), disabled: !editable });
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const save = el("button", { class: "btn btn-dark", type: "submit", text: a ? "Save changes" : "Save announcement" });

  const form = el("form", { novalidate: true },
    field("Title", title), field("Message", body),
    el("div", { class: "form-row" }, field("Category", category), field("Status", status),
      field("Show from (Philippine time)", from, "Leave empty to show right away"), field("Hide after", until, "Leave empty to never expire")),
    error, editable ? el("div", { class: "inline-actions" }, save) : null);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (title.value.trim().length < 3) return setError(error, "Enter a title (at least 3 characters).");
    if (!body.value.trim()) return setError(error, "Write the announcement message.");
    const publishAt = fromManilaInput(from.value), expiresAt = fromManilaInput(until.value);
    if (publishAt && expiresAt && new Date(expiresAt) <= new Date(publishAt)) return setError(error, "The hide time must be after the show time.");
    const fields = { title: title.value.trim(), body: body.value.trim(), category: category.value, status: status.value, publish_at: publishAt, expires_at: expiresAt };
    const ok = await submitWith(save, "Saving…", error, () => api.saveAnnouncement(a ? a.id : null, fields));
    if (ok) { closeModal(); toast(status.value === "published" ? "Saved. Residents can now see it." : "Saved. Residents cannot see it yet.", "Announcement saved"); load(); }
  });
  openModal(a ? (editable ? "Edit announcement" : "Announcement") : "New announcement", form);
  title.focus();
}

document.getElementById("annNew").addEventListener("click", () => openForm(null));
onViewShown(name => { if (name === "s-announcements") load(); });
