// Admin: who can sign in and what role they have.
import { el, clear, emptyState, pill, dataTable, field, setError, askConfirm } from "../dom.js";
import * as api from "../staffData.js";
import { ROLE_LABELS } from "../auth.js";
import { formatDateShort } from "../schedule.js";
import { openModal, closeModal, onViewShown, toast } from "../shell.js";
import { submitWith } from "./ui.js";
import { myId } from "./app.js";

const STATUS = { pending: ["Waiting", "pill-review"], active: ["Active", "pill-ready"], suspended: ["Suspended", "pill-rejected"] };
let all = [];

function render() {
  const list = document.getElementById("userList");
  const q = document.getElementById("userSearch").value.trim().toLowerCase();
  const role = document.getElementById("userRole").value;
  const rows = all.filter(p => (!role || p.role === role) && (!q || (p.full_name || "").toLowerCase().includes(q) || p.email.toLowerCase().includes(q)));
  clear(list);
  list.append(dataTable([
    { label: "Person", cell: p => [el("b", { text: p.full_name || "(no name)" }), el("small", { text: p.email })] },
    { label: "Role", cell: p => ROLE_LABELS[p.role] },
    { label: "Status", cell: p => pill(STATUS[p.status][0], STATUS[p.status][1]) },
    { label: "Joined", cell: p => formatDateShort(p.created_at) },
    { label: "", cell: p => el("button", { class: "btn btn-light btn-small", type: "button", text: "Manage", onClick: () => openManage(p) }) }
  ], rows, "No accounts match."));
}

async function load() {
  const list = document.getElementById("userList");
  clear(list); list.append(emptyState("Loading…"));
  try { all = await api.listProfiles(); render(); }
  catch (e) { clear(list); list.append(emptyState(e.message)); }
}

function openManage(p) {
  const self = p.id === myId();
  const role = el("select", { id: "um-role", disabled: self }, Object.entries(ROLE_LABELS).map(([v, l]) => el("option", { value: v, text: l, selected: v === p.role })));
  const status = el("select", { id: "um-status", disabled: self }, Object.entries(STATUS).map(([v, [l]]) => el("option", { value: v, text: l, selected: v === p.status })));
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const actions = el("div", { class: "inline-actions" });
  const save = el("button", { class: "btn btn-dark", type: "button", text: "Save" });
  actions.append(save);

  save.addEventListener("click", () => {
    const patch = {};
    if (role.value !== p.role) patch.role = role.value;
    if (status.value !== p.status) patch.status = status.value;
    if (!Object.keys(patch).length) return setError(error, "Nothing has changed.");
    const describe = [patch.role ? `role to ${ROLE_LABELS[patch.role]}` : null, patch.status ? `status to ${STATUS[patch.status][0].toLowerCase()}` : null].filter(Boolean).join(" and ");
    askConfirm(actions, {
      message: `Change ${p.full_name || p.email}'s ${describe}?${patch.role === "admin" ? " Administrators can see and change almost everything." : ""}`,
      confirmText: "Yes, change it",
      onConfirm: async () => {
        const ok = await submitWith(save, "Saving…", error, () => api.updateProfile(p.id, patch));
        if (ok) { closeModal(); toast("The account was updated. The change applies the next time they open a page.", "Account updated"); load(); }
        else throw new Error("failed");
      },
      onCancel: () => {}
    });
  });

  openModal(p.full_name || p.email,
    el("p", { class: "small-muted", text: p.email }),
    self ? el("p", { class: "auth-alert-inline", role: "note", text: "You cannot change your own role or status. Ask another administrator." }) : null,
    el("div", { class: "form-row" }, field("Role", role), field("Status", status)),
    error, actions);
}

document.getElementById("userSearch").addEventListener("input", render);
document.getElementById("userRole").addEventListener("change", render);
onViewShown(name => { if (name === "s-users") load(); });
