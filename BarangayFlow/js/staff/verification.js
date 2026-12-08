// Staff: link a new sign-up to the right resident record and activate the account.
import { el, clear, emptyState, dataTable, field, setError } from "../dom.js";
import * as api from "../staffData.js";
import { formatDateShort } from "../schedule.js";
import { openModal, closeModal, onViewShown, toast, showView } from "../shell.js";
import { listName, submitWith } from "./ui.js";

async function load() {
  const list = document.getElementById("verifyList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    const rows = await api.listPendingAccounts();
    clear(list);
    list.append(dataTable([
      { label: "Name", cell: p => [el("b", { text: p.full_name || "(no name given)" }), el("small", { text: p.email })] },
      { label: "Registered", cell: p => formatDateShort(p.created_at) },
      { label: "", cell: p => el("div", { class: "row-actions" },
          el("button", { class: "btn btn-dark btn-small", type: "button", text: "Verify…", onClick: () => openVerify(p) }),
          el("button", { class: "btn btn-light btn-small", type: "button", text: "Suspend", onClick: () => suspend(p) })) }
    ], rows, "No accounts are waiting for verification."));
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

async function suspend(p) {
  try { await api.updateProfile(p.id, { status: "suspended" }); toast(`${p.email} was suspended.`, "Account suspended"); load(); }
  catch (e) { toast(e.message, "Could not suspend"); }
}

async function openVerify(p) {
  const holder = el("div", {}, emptyState("Loading resident records…"));
  openModal(`Verify ${p.full_name || p.email}`, holder);
  let residents;
  try { residents = await api.listUnlinkedResidents(); }
  catch (e) { clear(holder); holder.append(emptyState(e.message)); return; }

  clear(holder);
  if (residents.length === 0) {
    holder.append(emptyState("There are no resident records without an account. Add the resident on the Residents screen first, then come back."),
      el("button", { class: "btn btn-dark", type: "button", text: "Go to Residents", onClick: () => { closeModal(); showView("s-residents"); } }));
    return;
  }

  const filter = el("input", { type: "search", placeholder: "Type a name to narrow the list", "aria-label": "Search resident records" });
  const select = el("select", { size: "6", "aria-label": "Resident record" });
  const draw = () => {
    const q = filter.value.trim().toLowerCase();
    select.replaceChildren(...residents
      .filter(r => !q || listName(r).toLowerCase().includes(q))
      .map(r => el("option", { value: r.id, text: `${listName(r)} · born ${formatDateShort(r.birthdate)} · ${r.purok}` })));
  };
  filter.addEventListener("input", draw); draw();

  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const link = el("button", { class: "btn btn-dark", type: "button", text: "Link and activate account" });
  link.addEventListener("click", async () => {
    if (!select.value) return setError(error, "Select the matching resident record.");
    const ok = await submitWith(link, "Linking…", error, () => api.verifyAccount(p.id, select.value));
    if (ok) { closeModal(); toast(`${p.email} is now active and linked to a resident record.`, "Account verified"); load(); }
  });
  holder.append(
    el("p", { class: "small-muted", text: "Only link the account after you have confirmed that this person is the resident in the record." }),
    field("Find the resident record", filter), select, error, el("div", { class: "inline-actions" }, link));
}

onViewShown(name => { if (name === "s-verify") load(); });
