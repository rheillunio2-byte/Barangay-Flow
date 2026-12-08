// "My requests": list, filters and the details pop-up with progress history.
import { app, registerRenderer } from "./app.js";
import { el, clear, emptyState, pill, askConfirm, formatBytes } from "../dom.js";
import * as api from "../data.js";
import { REQUEST_STATUS, PICKUP_LABELS, formatPeso } from "../labels.js";
import { formatMoney, toCents } from "../finance.js";
import { formatDateShort, formatDateTime, addBusinessDays } from "../schedule.js";
import { openModal, closeModal, toast, detailList } from "../shell.js";
import { loadRequests } from "./loaders.js";

const ICONS = ["green", "peach", "blue"];
const GROUPS = {
  all: () => true,
  progress: r => ["submitted", "under_review"].includes(r.status),
  approved: r => r.status === "approved",
  closed: r => ["released", "rejected", "cancelled"].includes(r.status)
};
let filter = "all";

function estimateText(r) {
  if (["submitted", "under_review"].includes(r.status)) return "Est. " + formatDateShort(addBusinessDays(r.created_at, r.document_types.processing_days));
  if (r.status === "approved") return "Awaiting release";
  if (r.status === "released") return "Released " + formatDateShort(r.released_at);
  return "—";
}

function render() {
  Object.keys(GROUPS).forEach(key => {
    document.getElementById("count-" + key).textContent = app.requests.filter(GROUPS[key]).length;
  });
  const list = document.getElementById("requestList");
  clear(list);
  const rows = app.requests.filter(GROUPS[filter]);
  if (rows.length === 0) {
    list.append(emptyState(app.requests.length === 0
      ? "You have not requested any documents yet."
      : "No requests in this group."));
    return;
  }
  rows.forEach((r, i) => {
    const status = REQUEST_STATUS[r.status];
    list.append(el("div", { class: "table-row" },
      el("div", { class: "table-doc" },
        el("div", { class: "doc-icon " + ICONS[i % 3], "aria-hidden": "true" }, "▤"),
        el("div", {}, el("b", { text: r.document_types.name }), el("small", { text: r.reference_no }))),
      el("span", { text: formatDateShort(r.created_at) }),
      pill(status.label, status.pill),
      el("span", { text: estimateText(r) }),
      el("button", { class: "row-more", type: "button", "aria-label": `View details of ${r.reference_no}`, text: "···", onClick: () => openDetails(r) })));
  });
}

async function openDetails(r) {
  const status = REQUEST_STATUS[r.status];
  const history = el("div", {}, emptyState("Loading progress…"));
  const files = el("div", {});
  const actions = el("div", { class: "detail-actions" });
  const paymentCell = el("span", { text: Number(r.fee_amount) === 0 ? "No fee" : "Checking…" });

  openModal(r.document_types.name,
    detailList([
      ["Reference", r.reference_no],
      ["Status", pill(status.label, status.pill)],
      ["Submitted", formatDateTime(r.created_at)],
      ["Purpose", r.purpose],
      ["Pickup", PICKUP_LABELS[r.pickup_preference]],
      ["Fee", formatPeso(r.fee_amount)],
      ["Payment", paymentCell],
      ["Message from the barangay", r.staff_remarks]
    ]),
    el("h4", { class: "modal-sub", text: "Progress" }), history,
    files, actions,
    el("p", { class: "small-muted", text: "This is a request record only. A document is official once the barangay office has reviewed, approved and released it." }));

  if (["submitted", "under_review"].includes(r.status)) {
    actions.append(el("button", {
      class: "btn btn-light", type: "button", text: "Cancel this request",
      onClick: () => askConfirm(actions, {
        message: "Cancel this request? This cannot be undone.", confirmText: "Yes, cancel request",
        onConfirm: async () => {
          try { await api.cancelRequest(r.id); closeModal(); toast(`${r.reference_no} was cancelled.`, "Request cancelled"); await loadRequests(); }
          catch (e) { toast(e.message, "Could not cancel"); throw e; }
        }
      })
    }));
  }

  if (Number(r.fee_amount) > 0) {
    api.listRequestPayments(r.id).then(list => {
      const paid = list.find(p => p.status === "recorded");
      if (paid) paymentCell.textContent = `Paid ${formatMoney(toCents(paid.amount))} on ${formatDateTime(paid.paid_at)} (record ${paid.reference_no})`;
      else if (["submitted", "under_review", "approved"].includes(r.status)) paymentCell.textContent = `${formatMoney(toCents(r.fee_amount))} due. Pay in person at the barangay treasurer's office. Online payment is not available.`;
      else paymentCell.textContent = "No payment recorded";
    }).catch(() => { paymentCell.textContent = "Could not check"; });
  }

  try {
    const rows = await api.getRequestHistory(r.id);
    clear(history);
    history.append(el("ol", { class: "timeline" }, rows.map(h => el("li", {},
      el("b", { text: REQUEST_STATUS[h.to_status].label }),
      el("small", { text: formatDateTime(h.created_at) }),
      h.remarks ? el("p", { text: h.remarks }) : null))));
  } catch (e) { clear(history); history.append(emptyState(e.message)); }

  try {
    const list = await api.listAttachments({ requestId: r.id });
    if (list.length) {
      files.append(el("h4", { class: "modal-sub", text: "Supporting files" }),
        ...list.map(f => el("button", {
          class: "file-link", type: "button",
          text: `${f.file_name} (${formatBytes(f.size_bytes)})`,
          onClick: async () => { try { window.open(await api.getAttachmentLink(f.storage_path), "_blank", "noopener"); } catch (err) { toast(err.message, "Could not open file"); } }
        })));
    }
  } catch (e) { /* files are optional; ignore */ }
}

document.querySelectorAll(".filter-tab").forEach(tab => tab.addEventListener("click", () => {
  filter = tab.dataset.filter;
  document.querySelectorAll(".filter-tab").forEach(t => {
    t.classList.toggle("selected", t === tab);
    t.setAttribute("aria-pressed", String(t === tab));
  });
  render();
}));

registerRenderer(render);
