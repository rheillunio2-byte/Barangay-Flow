// Every call to Supabase from the resident pages lives here.
// Row Level Security in the database decides what each user may read or change;
// these functions simply ask, and turn errors into plain language.

import { supabase } from "./supabaseClient.js";
import { checkFile, safeFileName } from "./files.js";

const BUCKET = "private-uploads";

// Database errors -> messages a resident can understand.
export function friendlyDbError(error) {
  const text = String((error && error.message) || "");
  const code = String((error && error.code) || "");
  if (code === "P0001") return text;                           // a rule we wrote in the database (already plain English)
  if (code === "42501" || /row-level security|permission denied/i.test(text)) {
    return "You do not have permission to do that.";
  }
  if (code === "23505") return "That entry already exists.";
  if (code === "23514" || code === "22001" || code === "22007") return "Please check the details you entered.";
  if (/failed to fetch|network|load failed/i.test(text)) return "Cannot reach the server. Check your internet connection and try again.";
  if (/jwt|token/i.test(text)) return "Your session has expired. Please sign in again.";
  return "Something went wrong. Please try again.";
}

async function run(query) {
  const { data, error } = await query;
  if (error) throw new Error(friendlyDbError(error));
  return data;
}

// ---------- Profile and resident record ----------
export async function getMyResident(userId) {
  return run(supabase.from("residents")
    .select("id, first_name, middle_name, last_name, suffix, purok, street_address")
    .eq("profile_id", userId).maybeSingle());
}

export async function updateMyProfile(userId, { fullName, phone }) {
  const rows = await run(supabase.from("profiles")
    .update({ full_name: fullName, phone })
    .eq("id", userId).select("id, full_name, phone"));
  if (!rows || rows.length !== 1) throw new Error("Your profile could not be saved.");
  return rows[0];
}

// ---------- Document requests ----------
export async function listDocumentTypes() {
  return run(supabase.from("document_types")
    .select("id, code, name, description, fee, processing_days")
    .eq("is_active", true).order("name"));
}

export async function listMyRequests() {
  return run(supabase.from("document_requests")
    .select("id, reference_no, status, purpose, pickup_preference, fee_amount, staff_remarks, created_at, released_at, document_types(name, processing_days)")
    .order("created_at", { ascending: false }).limit(100));
}

export async function createRequest({ residentId, documentTypeId, purpose, pickup }) {
  return run(supabase.from("document_requests")
    .insert({ resident_id: residentId, document_type_id: documentTypeId, purpose, pickup_preference: pickup })
    .select("id, reference_no").single());
}

export async function cancelRequest(id) {
  const rows = await run(supabase.from("document_requests").update({ status: "cancelled" }).eq("id", id).select("id"));
  if (!rows || rows.length !== 1) throw new Error("This request can no longer be cancelled.");
}

export async function getRequestHistory(requestId) {
  return run(supabase.from("request_status_history")
    .select("from_status, to_status, remarks, created_at")
    .eq("request_id", requestId).order("created_at"));
}

// Payments recorded for one of my requests (residents can read only their own).
export async function listRequestPayments(requestId) {
  return run(supabase.from("payments")
    .select("reference_no, amount, method, status, paid_at")
    .eq("request_id", requestId).order("paid_at", { ascending: false }));
}

// ---------- Concerns ----------
export async function listMyConcerns() {
  return run(supabase.from("concerns")
    .select("id, reference_no, category, location, description, status, resolution_notes, resolved_at, created_at")
    .order("created_at", { ascending: false }).limit(100));
}

export async function createConcern({ category, location, description }) {
  return run(supabase.from("concerns").insert({ category, location, description })
    .select("id, reference_no").single());
}

export async function listConcernNotes(concernId) {
  return run(supabase.from("concern_updates")
    .select("id, author_id, note, created_at")
    .eq("concern_id", concernId).eq("is_internal", false).order("created_at"));
}

export async function addConcernNote(concernId, note) {
  return run(supabase.from("concern_updates")
    .insert({ concern_id: concernId, note, is_internal: false }).select("id").single());
}

// ---------- Attachments (private storage) ----------
// target is { concernId } or { requestId }. Returns nothing; throws on failure.
export async function uploadAttachment(userId, target, file) {
  const { mime } = await checkFile(file);                       // real type from the file's first bytes
  const path = `${userId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;

  const upload = await supabase.storage.from(BUCKET).upload(path, file, { contentType: mime, upsert: false });
  if (upload.error) throw new Error("The file could not be uploaded.");

  const { error } = await supabase.from("attachments").insert({
    concern_id: target.concernId || null,
    request_id: target.requestId || null,
    storage_path: path,
    file_name: file.name.slice(0, 200),
    mime_type: mime,
    size_bytes: file.size
  });
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]);         // allowed only for never-attached files
    throw new Error("The file could not be attached.");
  }
}

export async function listAttachments(target) {
  const column = target.concernId ? "concern_id" : "request_id";
  return run(supabase.from("attachments")
    .select("id, file_name, mime_type, size_bytes, storage_path")
    .eq(column, target.concernId || target.requestId).order("created_at"));
}

// Files are never public. A signed link works for one minute.
export async function getAttachmentLink(storagePath) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(storagePath, 60);
  if (error || !data) throw new Error("The file could not be opened.");
  return data.signedUrl;
}

// ---------- Announcements and notifications ----------
export async function listAnnouncements() {
  return run(supabase.from("announcements")
    .select("id, title, body, category, publish_at, created_at")
    .order("publish_at", { ascending: false, nullsFirst: false }).limit(10));
}

export async function listNotifications() {
  return run(supabase.from("notifications")
    .select("id, title, body, link_view, is_read, created_at")
    .order("created_at", { ascending: false }).limit(30));
}

export async function markAllNotificationsRead() {
  await run(supabase.from("notifications").update({ is_read: true }).eq("is_read", false));
}

// ---------- Appointments ----------
export async function getAppointmentConfig() {
  const [services, settings, hours, closures] = await Promise.all([
    run(supabase.from("appointment_services").select("id, name").eq("is_active", true).order("name")),
    run(supabase.from("appointment_settings").select("slot_minutes, max_advance_days, min_notice_hours").maybeSingle()),
    run(supabase.from("office_hours").select("weekday, is_open, open_time, close_time, break_start, break_end").order("weekday")),
    run(supabase.from("office_closures").select("closure_date, reason").order("closure_date"))
  ]);
  return { services, settings, hours, closures };
}

export async function getSlots(dateStr) {
  return run(supabase.rpc("get_available_slots", { p_date: dateStr }));
}

export async function bookAppointment({ serviceId, date, startTime, notes }) {
  return run(supabase.from("appointments")
    .insert({ service_id: serviceId, appointment_date: date, start_time: startTime, notes: notes || null })
    .select("id, reference_no").single());
}

export async function listMyAppointments() {
  return run(supabase.from("appointments")
    .select("id, reference_no, appointment_date, start_time, end_time, status, notes, staff_remarks, appointment_services(name)")
    .order("appointment_date", { ascending: false }).order("start_time", { ascending: false }).limit(50));
}

export async function cancelAppointment(id) {
  const rows = await run(supabase.from("appointments").update({ status: "cancelled" }).eq("id", id).select("id"));
  if (!rows || rows.length !== 1) throw new Error("This appointment can no longer be cancelled.");
}
