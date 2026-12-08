// Staff: review document requests, approve / reject / release, print certificates.
import { el, clear, emptyState, pill, dataTable, tabBar, askConfirm, setError, formatBytes } from "../dom.js";
import * as api from "../staffData.js";
import { REQUEST_STATUS, PICKUP_LABELS, formatPeso } from "../labels.js";
import { formatMoney, toCents } from "../finance.js";
import { formatDateShort, formatDateTime, formatDateLong, manilaParts } from "../schedule.js";
import { openModal, closeModal, onViewShown, toast, detailList } from "../shell.js";
import { fillTemplate, canPrint, buildSheet, printSheet } from "../print.js";
import { barangayName } from "../supabaseClient.js";
import { fullName, submitWith } from "./ui.js";
import { staff } from "./app.js";

const GROUPS = {
  review:   ["submitted", "under_review"],
  approved: ["approved"],
  closed:   ["released", "rejected", "cancelled"],
  all:      null
};
let group = "review";

async function load() {
  const list = document.getElementById("reqList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    const rows = await api.listRequests(GROUPS[group]);
    clear(list);
    list.append(dataTable([
      { label: "Reference", cell: r => [el("b", { text: r.reference_no }), el("small", { text: formatDateShort(r.created_at) })] },
      { label: "Resident", cell: r => [el("b", { text: fullName(r.residents) }), el("small", { text: r.residents.purok })] },
      { label: "Document", cell: r => r.document_types.name },
      { label: "Status", cell: r => pill(REQUEST_STATUS[r.status].label, REQUEST_STATUS[r.status].pill) },
      { label: "", cell: r => el("button", { class: "btn btn-light btn-small", type: "button", text: "Open", onClick: () => openRequest(r) })}
    ], rows, "No requests in this group."));
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

async function openRequest(r) {
  const status = REQUEST_STATUS[r.status];
  const history = el("div", {}, emptyState("Loading…"));
  const files = el("div", {});
  const actions = el("div", { class: "detail-actions" });
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const remarks = el("textarea", { rows: "3", maxlength: "500", "aria-label": "Message to the resident" });
  const paymentCell = el("span", { text: "Checking…" });

  openModal(`${r.document_types.name} · ${r.reference_no}`,
    detailList([
      ["Status", pill(status.label, status.pill)],
      ["Resident", fullName(r.residents)],
      ["Address", `${r.residents.street_address}, ${r.residents.purok}`],
      ["Purpose", r.purpose],
      ["Pickup", PICKUP_LABELS[r.pickup_preference]],
      ["Fee", formatPeso(r.fee_amount)],
      ["Payment", paymentCell],
      ["Submitted", formatDateTime(r.created_at)],
      ["Message sent", r.staff_remarks]
    ]),
    files,
    el("h4", { class: "modal-sub", text: "Progress" }), history,
    el("h4", { class: "modal-sub", text: "Decision" }),
    el("label", { class: "field" }, "Message to the resident (required when rejecting)", remarks),
    error, actions);

  const change = (to, button, busy) => submitWith(button, busy, error, async () => {
    await api.updateRequest(r.id, { status: to, staff_remarks: remarks.value.trim() || null });
  }).then(done => { if (done) { closeModal(); toast(`${r.reference_no} is now ${REQUEST_STATUS[to].label.toLowerCase()}.`, "Request updated"); load(); } });

  const button = (text, cls, onClick) => el("button", { class: "btn " + cls + " btn-small", type: "button", text, onClick });
  if (r.status === "submitted") {
    const b = button("Start review", "btn-light", () => change("under_review", b, "Saving…")); actions.append(b);
  }
  if (["submitted", "under_review"].includes(r.status)) {
    const approve = button("Approve", "btn-dark", () => change("approved", approve, "Saving…"));
    const reject = button("Reject", "btn-light", () => {
      if (!remarks.value.trim()) return setError(error, "Write a message explaining why the request is rejected.");
      setError(error, "");
      askConfirm(actions, { message: "Reject this request? The resident will be notified.", confirmText: "Yes, reject", onConfirm: () => change("rejected", reject, "Saving…") });
    });
    actions.append(approve, reject);
  }
  if (r.status === "approved") {
    const release = button("Mark as released", "btn-dark", () => askConfirm(actions, {
      message: "Mark this document as handed over to the resident?", confirmText: "Yes, released", cancelText: "Not yet",
      onConfirm: () => change("released", release, "Saving…")
    }));
    actions.append(release);
  }
  if (canPrint(r.status)) actions.append(button("Print certificate", "btn-light", () => openPrintPreview(r)));

  api.getRequestPaymentStatus(r.id).then(p => {
    if (!p || Number(p.fee_amount) === 0) paymentCell.textContent = "No fee";
    else if (p.is_paid) paymentCell.textContent = `Paid · record ${p.payment_reference}`;
    else paymentCell.textContent = `Not paid yet · ${formatMoney(toCents(p.fee_amount))} due at the treasurer's office`;
  }).catch(() => { paymentCell.textContent = "Could not check"; });

  api.getRequestHistory(r.id).then(rows => {
    clear(history);
    history.append(el("ol", { class: "timeline" }, rows.map(h => el("li", {},
      el("b", { text: REQUEST_STATUS[h.to_status].label }), el("small", { text: formatDateTime(h.created_at) }),
      h.remarks ? el("p", { text: h.remarks }) : null))));
  }).catch(e => { clear(history); history.append(emptyState(e.message)); });

  api.listAttachments({ requestId: r.id }).then(list => {
    if (!list.length) return;
    files.append(el("h4", { class: "modal-sub", text: "Supporting files" }), ...list.map(f => el("button", {
      class: "file-link", type: "button", text: `${f.file_name} (${formatBytes(f.size_bytes)})`,
      onClick: async () => { try { window.open(await api.getAttachmentLink(f.storage_path), "_blank", "noopener"); } catch (e) { toast(e.message, "Could not open file"); } }
    })));
  }).catch(() => {});
}

async function openPrintPreview(r) {
  try {
    const type = await api.getTemplate(r.document_type_id);
    const body = fillTemplate(type.template_body, {
      full_name: fullName(r.residents), address: `${r.residents.street_address}, ${r.residents.purok}`,
      purpose: r.purpose, date_issued: formatDateLong(manilaParts().dateStr), reference_no: r.reference_no, barangay_name: barangayName
    });
    const sheet = buildSheet({ title: type.name, body, barangayName });
    const preview = el("div", { class: "print-preview" }, sheet.cloneNode(true));
    const error = el("p", { class: "form-error", role: "alert", hidden: true });
    const print = el("button", { class: "btn btn-dark", type: "button", text: "Print" });
    print.addEventListener("click", async () => {
      setError(error, "");
      try { await api.logEvent("document.print", 1, r.id); }                 // printing is recorded before it happens
      catch (e) { return setError(error, "Printing was not recorded in the activity log, so it was cancelled: " + e.message); }
      printSheet(sheet);
    });
    openModal("Print preview", el("p", { class: "small-muted", text: "Check the wording, then print. The printed page must be signed and sealed by an authorized barangay official before it is valid." }),
      preview, error, el("div", { class: "inline-actions" }, print));
  } catch (e) { toast(e.message, "Could not prepare the certificate"); }
}

document.getElementById("reqTabs").append(tabBar(
  [["review", "To review"], ["approved", "Approved"], ["closed", "Closed"], ["all", "All"]], group,
  key => { group = key; load(); }));
onViewShown(name => { if (name === "s-requests") load(); });
