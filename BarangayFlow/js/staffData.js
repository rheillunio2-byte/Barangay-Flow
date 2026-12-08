// Every Supabase call made by the staff screens.
// Row Level Security and the guard triggers in the database decide what each role
// may do. These functions ask, and turn errors into plain language.
// (Resident-side calls live in data.js; some are shared and re-exported here.)

import { supabase } from "./supabaseClient.js";
import { friendlyDbError, listAttachments, getAttachmentLink, getRequestHistory } from "./data.js";
import { manilaDayRange } from "./schedule.js";

export { listAttachments, getAttachmentLink, getRequestHistory };

async function run(query) {
  const { data, error } = await query;
  if (error) throw new Error(staffError(error));
  return data;
}

function staffError(error) {
  const text = String((error && error.message) || "");
  if ((error && error.code) === "23505" && /residents_no_duplicates/.test(text)) {
    return "This resident is already recorded (same name and birthdate).";
  }
  if ((error && error.code) === "23505" && /document_types_code_key/.test(text)) return "A service with that code already exists.";
  if ((error && error.code) === "23505" && /households_household_no_key/.test(text)) return "That household number is already used.";
  if ((error && error.code) === "23505" && /payments_or_number_unique/.test(text)) return "That official receipt number has already been used.";
  if ((error && error.code) === "23505" && /payments_one_active_per_request/.test(text)) return "This request already has a recorded payment.";
  if ((error && error.code) === "23505" && /profile_id/.test(text)) return "That record is already linked.";
  return friendlyDbError(error);
}

async function count(table, statuses) {
  const { count: total, error } = await supabase.from(table)
    .select("id", { count: "exact", head: true }).in("status", statuses);
  if (error) throw new Error(staffError(error));
  return total || 0;
}

// Only resident sign-ups waiting for verification (the same list the Verify screen shows).
async function countPendingResidentAccounts() {
  const { count: total, error } = await supabase.from("profiles")
    .select("id", { count: "exact", head: true }).eq("role", "resident").eq("status", "pending");
  if (error) throw new Error(staffError(error));
  return total || 0;
}

// ---------- Work queue ----------
export async function getQueueCounts(role) {
  const out = {};
  const jobs = [];
  if (["admin", "secretary"].includes(role)) {
    jobs.push(count("document_requests", ["submitted", "under_review"]).then(n => { out.requests = n; }));
    jobs.push(count("document_requests", ["approved"]).then(n => { out.toRelease = n; }));
    jobs.push(count("appointments", ["pending"]).then(n => { out.appointments = n; }));
    jobs.push(countPendingResidentAccounts().then(n => { out.accounts = n; }));
  }
  if (["admin", "secretary", "official"].includes(role)) {
    jobs.push(count("concerns", ["submitted", "under_review", "in_progress"]).then(n => { out.concerns = n; }));
  }
  await Promise.all(jobs);
  return out;
}

// ---------- Residents and households ----------
const RESIDENT_COLUMNS = "id, profile_id, household_id, is_household_head, first_name, middle_name, last_name, suffix, birthdate, sex, civil_status, contact_number, occupation, purok, street_address, residency_since, status";
export const PAGE_SIZE = 20;

// Removes characters that have a special meaning in search filters.
const cleanSearch = (q) => String(q || "").replace(/[%,()*\\]/g, " ").trim();

export async function listResidents({ search = "", status = "", page = 0 } = {}) {
  let query = supabase.from("residents").select(RESIDENT_COLUMNS, { count: "exact" })
    .order("last_name").order("first_name").range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
  const q = cleanSearch(search);
  if (q) query = query.or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%`);
  if (status) query = query.eq("status", status);
  const { data, error, count: total } = await query;
  if (error) throw new Error(staffError(error));
  return { rows: data, total: total || 0 };
}

export async function listAllResidentsForExport() {
  return run(supabase.from("residents").select(RESIDENT_COLUMNS).order("last_name").order("first_name").limit(10000));
}

export async function saveResident(id, fields) {
  const query = id
    ? supabase.from("residents").update(fields).eq("id", id).select("id")
    : supabase.from("residents").insert(fields).select("id");
  const rows = await run(query);
  if (!rows || rows.length !== 1) throw new Error("The resident record could not be saved.");
  return rows[0];
}

export async function listHouseholds() {
  return run(supabase.from("households").select("id, household_no, purok, street_address").order("purok").order("street_address").limit(500));
}

export async function createHousehold(fields) {
  return run(supabase.from("households").insert(fields).select("id, household_no, purok, street_address").single());
}

export async function logEvent(action, countValue, recordId = null) {
  await run(supabase.rpc("log_client_event", { p_action: action, p_count: countValue, p_record: recordId }));
}

// ---------- Account verification and accounts ----------
export async function listPendingAccounts() {
  return run(supabase.from("profiles").select("id, email, full_name, phone, role, status, created_at")
    .eq("role", "resident").eq("status", "pending").order("created_at"));
}

export async function listUnlinkedResidents() {
  return run(supabase.from("residents")
    .select("id, first_name, middle_name, last_name, suffix, birthdate, purok, street_address")
    .is("profile_id", null).eq("status", "active").order("last_name").limit(500));
}

export async function verifyAccount(profileId, residentId) {
  await run(supabase.rpc("verify_resident_account", { p_profile_id: profileId, p_resident_id: residentId }));
}

export async function listProfiles() {
  return run(supabase.from("profiles").select("id, email, full_name, role, status, created_at").order("created_at", { ascending: false }).limit(500));
}

export async function updateProfile(id, patch) {
  const rows = await run(supabase.from("profiles").update(patch).eq("id", id).select("id, role, status"));
  if (!rows || rows.length !== 1) throw new Error("The account could not be updated.");
  return rows[0];
}

export async function listAudit() {
  return run(supabase.from("audit_log").select("id, actor_id, action, table_name, record_id, details, created_at")
    .order("created_at", { ascending: false }).limit(150));
}

// ---------- Document requests ----------
export async function listRequests(statuses) {
  let query = supabase.from("document_requests")
    .select("id, reference_no, status, purpose, pickup_preference, fee_amount, staff_remarks, created_at, released_at, document_type_id, document_types(name), residents(first_name, middle_name, last_name, suffix, purok, street_address)")
    .order("created_at", { ascending: false }).limit(200);
  if (statuses && statuses.length) query = query.in("status", statuses);
  return run(query);
}

export async function updateRequest(id, patch) {
  const rows = await run(supabase.from("document_requests").update(patch).eq("id", id).select("id, status"));
  if (!rows || rows.length !== 1) throw new Error("The request could not be updated.");
  return rows[0];
}

export async function getTemplate(documentTypeId) {
  return run(supabase.from("document_types").select("id, name, template_body").eq("id", documentTypeId).single());
}

// ---------- Concerns ----------
export async function listConcerns(statuses) {
  let query = supabase.from("concerns")
    .select("id, reference_no, category, location, description, status, assigned_to, resolution_notes, resolved_at, created_at, submitter:profiles!submitted_by(full_name)")
    .order("created_at", { ascending: false }).limit(200);
  if (statuses && statuses.length) query = query.in("status", statuses);
  return run(query);
}

export async function updateConcern(id, patch) {
  const rows = await run(supabase.from("concerns").update(patch).eq("id", id).select("id, status"));
  if (!rows || rows.length !== 1) throw new Error("The concern could not be updated.");
  return rows[0];
}

export async function listConcernNotesAll(concernId) {
  return run(supabase.from("concern_updates").select("id, author_id, note, is_internal, created_at")
    .eq("concern_id", concernId).order("created_at"));
}

export async function addConcernNote(concernId, note, isInternal) {
  return run(supabase.from("concern_updates").insert({ concern_id: concernId, note, is_internal: isInternal }).select("id").single());
}

export async function listAssignableStaff() {
  return run(supabase.from("profiles").select("id, full_name, role").eq("status", "active")
    .in("role", ["admin", "secretary", "official"]).order("full_name"));
}

// ---------- Appointments ----------
export async function listAppointments() {
  return run(supabase.from("appointments")
    .select("id, reference_no, appointment_date, start_time, end_time, status, notes, staff_remarks, appointment_services(name), booker:profiles!booked_by(full_name)")
    .order("appointment_date", { ascending: true }).order("start_time", { ascending: true }).limit(300));
}

export async function updateAppointment(id, patch) {
  const rows = await run(supabase.from("appointments").update(patch).eq("id", id).select("id, status"));
  if (!rows || rows.length !== 1) throw new Error("The appointment could not be updated.");
  return rows[0];
}

export async function listClosures() {
  return run(supabase.from("office_closures").select("closure_date, reason").order("closure_date"));
}
export async function addClosure(closure_date, reason) {
  await run(supabase.from("office_closures").insert({ closure_date, reason }));
}
export async function removeClosure(closure_date) {
  await run(supabase.from("office_closures").delete().eq("closure_date", closure_date));
}

export async function getSchedule() {
  const [hours, settings, services] = await Promise.all([
    run(supabase.from("office_hours").select("weekday, is_open, open_time, close_time, break_start, break_end").order("weekday")),
    run(supabase.from("appointment_settings").select("slot_minutes, max_per_slot, max_advance_days, min_notice_hours, max_active_per_user").maybeSingle()),
    run(supabase.from("appointment_services").select("id, name, is_active").order("name"))
  ]);
  return { hours, settings, services };
}
export async function saveHours(weekday, patch) {
  const rows = await run(supabase.from("office_hours").update(patch).eq("weekday", weekday).select("weekday"));
  if (!rows || rows.length !== 1) throw new Error("The office hours could not be saved.");
}
export async function saveSettings(patch) {
  const rows = await run(supabase.from("appointment_settings").update(patch).eq("id", true).select("id"));
  if (!rows || rows.length !== 1) throw new Error("The settings could not be saved.");
}

// ---------- Announcements ----------
export async function listAnnouncements() {
  return run(supabase.from("announcements").select("id, title, body, category, status, publish_at, expires_at, created_at")
    .order("created_at", { ascending: false }).limit(200));
}
export async function saveAnnouncement(id, fields) {
  const query = id
    ? supabase.from("announcements").update(fields).eq("id", id).select("id")
    : supabase.from("announcements").insert(fields).select("id");
  const rows = await run(query);
  if (!rows || rows.length !== 1) throw new Error("The announcement could not be saved.");
}
export async function deleteAnnouncement(id) {
  await run(supabase.from("announcements").delete().eq("id", id));
}

// ---------- Document services ----------
export async function listAllDocTypes() {
  return run(supabase.from("document_types").select("id, code, name, description, fee, processing_days, template_body, is_active").order("name"));
}
export async function saveDocType(id, fields) {
  const query = id
    ? supabase.from("document_types").update(fields).eq("id", id).select("id")
    : supabase.from("document_types").insert(fields).select("id");
  const rows = await run(query);
  if (!rows || rows.length !== 1) throw new Error("The service could not be saved.");
}

// ---------- Payments (treasurer and administrator) ----------
const PAYMENT_COLUMNS = "id, reference_no, or_number, request_id, resident_id, payer_name, service_name, description, amount, method, transaction_ref, status, paid_at, recorded_by, void_reason, voided_at";
export const PAYMENT_PAGE_SIZE = 25;
const EXPORT_LIMIT = 10000;

// filters: { from: "YYYY-MM-DD", to: "YYYY-MM-DD", status, method, search }
function paymentQuery(query, f) {
  const { fromIso, toIso } = manilaDayRange(f.from, f.to);
  query = query.gte("paid_at", fromIso).lt("paid_at", toIso);
  if (f.status) query = query.eq("status", f.status);
  if (f.method) query = query.eq("method", f.method);
  const q = cleanSearch(f.search);
  if (q) query = query.or(`payer_name.ilike.%${q}%,reference_no.ilike.%${q}%,or_number.ilike.%${q}%`);
  return query;
}

export async function listPayments(filters, page = 0) {
  const query = paymentQuery(supabase.from("payments").select(PAYMENT_COLUMNS, { count: "exact" }), filters)
    .order("paid_at", { ascending: false }).range(page * PAYMENT_PAGE_SIZE, page * PAYMENT_PAGE_SIZE + PAYMENT_PAGE_SIZE - 1);
  const { data, error, count: total } = await query;
  if (error) throw new Error(staffError(error));
  return { rows: data, total: total || 0 };
}

// Every payment in the range, for totals and export. `truncated` is true if there were more than the limit.
export async function listPaymentsInRange(filters) {
  const rows = await run(paymentQuery(supabase.from("payments").select(PAYMENT_COLUMNS), filters)
    .order("paid_at", { ascending: false }).limit(EXPORT_LIMIT + 1));
  return { rows: rows.slice(0, EXPORT_LIMIT), truncated: rows.length > EXPORT_LIMIT };
}

export async function recordPayment(fields) {
  return run(supabase.from("payments").insert(fields).select(PAYMENT_COLUMNS).single());
}

export async function voidPayment(id, reason) {
  const rows = await run(supabase.from("payments").update({ status: "voided", void_reason: reason }).eq("id", id).select("id"));
  if (!rows || rows.length !== 1) throw new Error("The payment could not be voided.");
}

export async function findRequestForPayment(reference) {
  const rows = await run(supabase.rpc("find_request_for_payment", { p_reference: reference }));
  return rows && rows.length ? rows[0] : null;
}

export async function searchResidentsBasic(query) {
  return run(supabase.rpc("search_residents_basic", { p_query: query }));
}

// For the secretary: is this request paid? (Secretaries cannot read payment records.)
export async function getRequestPaymentStatus(requestId) {
  const rows = await run(supabase.rpc("request_payment_status", { p_request_id: requestId }));
  return rows && rows.length ? rows[0] : null;
}

export async function saveFee(id, fee) {
  const rows = await run(supabase.from("document_types").update({ fee }).eq("id", id).select("id"));
  if (!rows || rows.length !== 1) throw new Error("The fee could not be saved.");
}

// ---------- Reports ----------
// Totals are calculated in the database and contain only the sections this role may see.
export async function getReportSummary({ from, to, documentType = null, concernCategory = null, purok = null }) {
  return run(supabase.rpc("report_summary", {
    p_from: from, p_to: to, p_document_type: documentType || null,
    p_concern_category: concernCategory || null, p_purok: purok || null
  }));
}
