// Treasurer and administrator: record, void, print and export payments, and see totals.
// Payments are recorded by hand. There is no online payment, and no card details are stored.
import { el, clear, emptyState, pill, dataTable, field, setError, askConfirm } from "../dom.js";
import * as api from "../staffData.js";
import { METHOD_LABELS, summarize, toCents, formatMoney, looksLikeCardNumber } from "../finance.js";
import { formatDateTime, formatDateShort, manilaParts } from "../schedule.js";
import { openModal, closeModal, onViewShown, toast } from "../shell.js";
import { toCsv, downloadText } from "../csv.js";
import { buildSheet, printSheet } from "../print.js";
import { barangayName } from "../supabaseClient.js";
import { askRemark, submitWith } from "./ui.js";

const today = () => manilaParts().dateStr;
const state = { from: today().slice(0, 8) + "01", to: today(), status: "", method: "", search: "", page: 0, total: 0 };
let searchTimer;

const filters = () => ({ from: state.from, to: state.to, status: state.status, method: state.method, search: state.search });
const pesos = (amount) => formatMoney(toCents(amount));

// ---------- List and summary ----------
async function load() {
  const errorBox = document.getElementById("payError");
  if (state.from > state.to) return setError(errorBox, "The start date must not be after the end date.");
  setError(errorBox, "");
  const list = document.getElementById("payList");
  clear(list); list.append(emptyState("Loading…"));
  try {
    const [page, all] = await Promise.all([api.listPayments(filters(), state.page), api.listPaymentsInRange(filters())]);
    state.total = page.total;
    clear(list);
    list.append(dataTable([
      { label: "Record", cell: p => [el("b", { text: p.reference_no }), el("small", { text: formatDateTime(p.paid_at) })] },
      { label: "OR no.", cell: p => p.or_number || "—" },
      { label: "Received from", cell: p => [el("b", { text: p.payer_name }), el("small", { text: p.description })] },
      { label: "Amount", cell: p => el("b", { class: "nowrap", text: pesos(p.amount) }) },
      { label: "Method", cell: p => METHOD_LABELS[p.method] },
      { label: "Status", cell: p => [p.status === "recorded" ? pill("Recorded", "pill-ready") : pill("Voided", "pill-rejected"), p.void_reason ? el("small", { text: p.void_reason }) : null] },
      { label: "", cell: p => el("div", { class: "row-actions" },
          el("button", { class: "btn btn-light btn-small", type: "button", text: "Print", onClick: () => openPrintRecord(p) }),
          p.status === "recorded" ? el("button", { class: "btn btn-light btn-small", type: "button", text: "Void…", onClick: () => voidPayment(p) }) : null) }
    ], page.rows, state.search || state.status || state.method ? "No payments match these filters." : "No payments recorded in these dates."));
    renderPager();
    renderSummary(all);
  } catch (e) { clear(list); list.append(emptyState(e.message)); }
}

function renderPager() {
  const pager = document.getElementById("payPager");
  clear(pager);
  if (state.total === 0) return;
  const size = api.PAYMENT_PAGE_SIZE;
  const from = state.page * size + 1, to = Math.min(state.total, (state.page + 1) * size);
  pager.append(el("span", { text: `Showing ${from}–${to} of ${state.total}` }),
    el("div", { class: "inline-actions" },
      el("button", { class: "btn btn-light btn-small", type: "button", text: "← Previous", disabled: state.page === 0, onClick: () => { state.page--; load(); } }),
      el("button", { class: "btn btn-light btn-small", type: "button", text: "Next →", disabled: to >= state.total, onClick: () => { state.page++; load(); } })));
}

function renderSummary({ rows, truncated }) {
  const s = summarize(rows);
  const cards = document.getElementById("payCards");
  clear(cards);
  const card = (label, value, note) => el("div", { class: "queue-card static has-work" }, el("span", { text: label }), el("b", { text: value }), el("span", { text: note }));
  cards.append(
    card("Total collected", formatMoney(s.recordedCents), "Recorded payments only"),
    card("Transactions", String(s.recordedCount), "Recorded payments"),
    card("Voided", String(s.voidedCount), s.voidedCount ? formatMoney(s.voidedCents) + " not counted" : "None"));

  const box = document.getElementById("paySummary");
  clear(box);
  if (truncated) box.append(el("p", { class: "auth-alert-inline", role: "alert", text: "There are more than 10,000 payments in these dates, so these totals are incomplete. Please choose a shorter date range." }));
  const rowsOf = (bucket, labeler) => Object.entries(bucket).map(([key, v]) => ({ key, label: labeler(key), ...v }));
  const table = (title, rowsList, emptyText) => el("div", {}, el("h4", { class: "modal-sub", text: title }),
    dataTable([{ label: "Group", cell: r => r.label }, { label: "Payments", cell: r => String(r.count) }, { label: "Total", cell: r => el("b", { text: formatMoney(r.cents) }) }], rowsList, emptyText));
  box.append(
    table("By payment method", rowsOf(s.byMethod, k => METHOD_LABELS[k]), "No payments in these dates."),
    table("By service", rowsOf(s.byService, k => k).sort((a, b) => b.cents - a.cents), "No payments in these dates."),
    table("By day", rowsOf(s.byDay, k => formatDateShort(k)).sort((a, b) => b.key.localeCompare(a.key)), "No payments in these dates."));
}

// ---------- Record a payment ----------
function openRecord() {
  const mode = el("select", { id: "pr-mode" }, [["request", "Payment for a document request"], ["other", "Other payment (no request)"]].map(([v, l]) => el("option", { value: v, text: l })));
  let found = null, chosenResident = null;

  const refInput = el("input", { id: "pr-ref", maxlength: "30", placeholder: "e.g. BF-2026-0001", autocomplete: "off" });
  const findBtn = el("button", { class: "btn btn-light", type: "button", text: "Find request" });
  const foundBox = el("div", { id: "pr-found" });
  const requestBox = el("div", {}, el("div", { class: "toolbar" }, field("Request reference number", refInput), findBtn), foundBox);

  const nameInput = el("input", { id: "pr-name", maxlength: "60", placeholder: "At least 2 letters", autocomplete: "off" });
  const searchBtn = el("button", { class: "btn btn-light", type: "button", text: "Search" });
  const residentSelect = el("select", { id: "pr-resident", size: "4", "aria-label": "Matching residents" });
  const otherBox = el("div", { hidden: true }, el("div", { class: "toolbar" }, field("Resident name", nameInput), searchBtn), residentSelect);

  const amount = el("input", { id: "pr-amount", type: "number", min: "0.01", step: "0.01", inputmode: "decimal" });
  const method = el("select", { id: "pr-method" }, Object.entries(METHOD_LABELS).map(([v, l]) => el("option", { value: v, text: l })));
  const txRef = el("input", { id: "pr-tx", maxlength: "60", autocomplete: "off" });
  const orNo = el("input", { id: "pr-or", maxlength: "40", autocomplete: "off" });
  const desc = el("input", { id: "pr-desc", maxlength: "200" });
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const save = el("button", { class: "btn btn-dark", type: "submit", text: "Record payment" });

  const form = el("form", { novalidate: true },
    field("What is this payment for?", mode), requestBox, otherBox,
    el("div", { class: "form-row" }, field("Amount received (₱)", amount), field("Method", method),
      field("Official receipt no.", orNo, "Copy it from the official receipt you issued"),
      field("Reference no.", txRef, "From the payer's GCash or bank receipt. Never enter card numbers.")),
    field("Description", desc),
    error, el("div", { class: "inline-actions" }, save));

  mode.addEventListener("change", () => { requestBox.hidden = mode.value !== "request"; otherBox.hidden = mode.value !== "other"; found = null; chosenResident = null; });

  findBtn.addEventListener("click", async () => {
    clear(foundBox); found = null;
    if (!refInput.value.trim()) return setError(error, "Enter the request reference number.");
    setError(error, "");
    try {
      const r = await api.findRequestForPayment(refInput.value);
      if (!r) { foundBox.append(emptyState("No request was found with that reference number.")); return; }
      found = r;
      const blocked = r.already_paid ? "This request already has a recorded payment." : ["rejected", "cancelled"].includes(r.status) ? `This request was ${r.status}. Payments cannot be recorded for it.` : "";
      foundBox.append(el("div", { class: "found-card", role: "status" },
        el("b", { text: `${r.document_name} · ${r.reference_no}` }), el("br"), `From: ${r.payer_name}`, el("br"), `Fee: ${pesos(r.fee_amount)} · Status: ${r.status.replace("_", " ")}`,
        blocked ? el("div", { text: blocked, style: "margin-top:6px;font-weight:600" }) : null));
      if (blocked) { found = null; return; }
      amount.value = Number(r.fee_amount).toFixed(2);
      desc.value = `${r.document_name} fee (${r.reference_no})`;
    } catch (e) { setError(error, e.message); }
  });

  searchBtn.addEventListener("click", async () => {
    residentSelect.replaceChildren(); chosenResident = null;
    if (nameInput.value.trim().length < 2) return setError(error, "Type at least 2 letters of the resident's name.");
    setError(error, "");
    try {
      const rows = await api.searchResidentsBasic(nameInput.value);
      if (rows.length === 0) setError(error, "No active resident matches that name.");
      residentSelect.replaceChildren(...rows.map(r => el("option", { value: r.id, text: `${r.full_name} · ${r.purok}` })));
    } catch (e) { setError(error, e.message); }
  });
  residentSelect.addEventListener("change", () => { chosenResident = residentSelect.value; });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const cents = toCents(amount.value);
    const problem =
      mode.value === "request" && !found ? "Find the request first (press Find request)." :
      mode.value === "other" && !chosenResident ? "Search for the resident and select the name." :
      !(cents > 0) || !/^\d+(\.\d{1,2})?$/.test(amount.value.trim()) ? "Enter the amount received, like 50 or 50.00." :
      cents >= 100000000 ? "That amount is too large." :
      mode.value === "request" && cents < toCents(found.fee_amount) ? `The amount must cover the fee of ${pesos(found.fee_amount)}.` :
      desc.value.trim().length < 3 ? "Enter a description (at least 3 characters)." :
      looksLikeCardNumber(txRef.value) || looksLikeCardNumber(orNo.value) || looksLikeCardNumber(desc.value) ? "That looks like a payment card number. Never enter card numbers here." : "";
    if (problem) return setError(error, problem);

    const fields = {
      amount: cents / 100, method: method.value, description: desc.value.trim(),
      transaction_ref: txRef.value.trim() || null, or_number: orNo.value.trim() || null
    };
    if (mode.value === "request") fields.request_id = found.id; else fields.resident_id = chosenResident;
    let saved = null;
    const ok = await submitWith(save, "Saving…", error, async () => { saved = await api.recordPayment(fields); });
    if (ok) { closeModal(); toast(`Recorded as ${saved.reference_no}. Remember to issue the official receipt.`, "Payment recorded"); load(); openRecorded(saved); }
  });

  openModal("Record a payment", form);
  refInput.focus();
}

function openRecorded(p) {
  openModal("Payment recorded",
    el("p", { text: `Record ${p.reference_no} for ${pesos(p.amount)} from ${p.payer_name} was saved.` }),
    el("p", { class: "small-muted", text: "This record is not an official receipt. Issue the official receipt using the barangay's accountable form and enter its number on the record if you have not already." }),
    el("div", { class: "inline-actions" },
      el("button", { class: "btn btn-dark", type: "button", text: "Print this record", onClick: () => openPrintRecord(p) }),
      el("button", { class: "btn btn-light", type: "button", text: "Done", onClick: closeModal })));
}

// ---------- Void ----------
async function voidPayment(p) {
  const reason = await askRemark({ title: `Void ${p.reference_no}`, label: "Reason for voiding (required)", required: true, confirmText: "Void payment",
    hint: `${pesos(p.amount)} from ${p.payer_name}. A voided record cannot be restored. If it was entered wrongly, record a new one afterwards.` });
  if (!reason) return;
  try { await api.voidPayment(p.id, reason); toast(`${p.reference_no} was voided.`, "Payment voided"); load(); }
  catch (e) { toast(e.message, "Could not void"); }
}

// ---------- Print ----------
function openPrintRecord(p) {
  const lines = [
    `Record no.: ${p.reference_no}`,
    `Official receipt no.: ${p.or_number || "not entered"}`,
    `Date and time: ${formatDateTime(p.paid_at)}`,
    `Received from: ${p.payer_name}`,
    `For: ${p.description}`,
    `Amount: ${pesos(p.amount)}`,
    `Method: ${METHOD_LABELS[p.method]}`,
    p.transaction_ref ? `Reference: ${p.transaction_ref}` : null,
    p.status === "voided" ? `STATUS: VOIDED. Reason: ${p.void_reason}` : "Status: recorded"
  ].filter(Boolean).join("\n");
  const sheet = buildSheet({
    title: "Payment record", body: lines, barangayName, signatoryNote: "Barangay Treasurer",
    footer: "Internal payment record. This is not an official receipt."
  });
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const print = el("button", { class: "btn btn-dark", type: "button", text: "Print" });
  print.addEventListener("click", async () => {
    setError(error, "");
    try { await api.logEvent("payment.print", 1, p.id); }
    catch (e) { return setError(error, "Printing was not recorded in the activity log, so it was cancelled: " + e.message); }
    printSheet(sheet);
  });
  openModal("Print payment record", el("div", { class: "print-preview" }, sheet.cloneNode(true)), error, el("div", { class: "inline-actions" }, print));
}

// ---------- Export ----------
const EXPORT_COLUMNS = [
  { label: "Record no.", value: p => p.reference_no }, { label: "OR no.", value: p => p.or_number },
  { label: "Date and time", value: p => formatDateTime(p.paid_at) }, { label: "Received from", value: p => p.payer_name },
  { label: "Service", value: p => p.service_name }, { label: "Description", value: p => p.description },
  { label: "Amount", value: p => Number(p.amount).toFixed(2) }, { label: "Method", value: p => METHOD_LABELS[p.method] },
  { label: "Reference no.", value: p => p.transaction_ref }, { label: "Status", value: p => p.status },
  { label: "Void reason", value: p => p.void_reason }
];

function openExport() {
  const error = el("p", { class: "form-error", role: "alert", hidden: true });
  const go = el("button", { class: "btn btn-dark", type: "button", text: "Download CSV" });
  go.addEventListener("click", async () => {
    const ok = await submitWith(go, "Preparing…", error, async () => {
      const { rows, truncated } = await api.listPaymentsInRange(filters());
      if (truncated) throw new Error("There are more than 10,000 payments in these dates. Please choose a shorter date range.");
      await api.logEvent("payment.export", rows.length);
      downloadText(`payments-${state.from}-to-${state.to}.csv`, toCsv(EXPORT_COLUMNS, rows));
      toast(`${rows.length} payment record(s) exported.`, "Export ready");
    });
    if (ok) closeModal();
  });
  openModal("Export payment records",
    el("p", { text: `This exports the payments shown by your current filters (${state.from} to ${state.to}). It contains names and amounts, so download it only for an authorized purpose and store it securely. The export is recorded in the activity log.` }),
    error, el("div", { class: "inline-actions" }, go));
}

// ---------- Wiring ----------
document.getElementById("payFrom").value = state.from;
document.getElementById("payTo").value = state.to;
document.getElementById("payMethod").append(...Object.entries(METHOD_LABELS).map(([v, l]) => el("option", { value: v, text: l })));
const refilter = () => { state.page = 0; load(); };
document.getElementById("payFrom").addEventListener("change", e => { if (e.target.value) { state.from = e.target.value; refilter(); } });
document.getElementById("payTo").addEventListener("change", e => { if (e.target.value) { state.to = e.target.value; refilter(); } });
document.getElementById("payStatus").addEventListener("change", e => { state.status = e.target.value; refilter(); });
document.getElementById("payMethod").addEventListener("change", e => { state.method = e.target.value; refilter(); });
document.getElementById("paySearch").addEventListener("input", e => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.search = e.target.value; refilter(); }, 300); });
document.getElementById("payRecord").addEventListener("click", openRecord);
document.getElementById("payExport").addEventListener("click", openExport);
onViewShown(name => { if (name === "s-payments") load(); });
