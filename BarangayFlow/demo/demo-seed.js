// Fictional data for DEMO MODE. Every name, number and date here is invented.
// Dates are relative to "today", so the dashboards and reports always look alive.
// Loaded only when someone clicks "Try the demo" and no real database is configured.

export const DEMO_PASSWORD = "Demo1234";

// The sign-in shortcuts shown on the login page in demo mode.
export const DEMO_ACCOUNTS = [
  { email: "maria@demo.test", name: "Maria Santos",   role: "Resident",             note: "Requests, concerns, appointments" },
  { email: "ana@demo.test",   name: "Ana Cruz",       role: "Barangay Secretary",   note: "Reviews requests, residents, certificates" },
  { email: "tom@demo.test",   name: "Tom Reyes",      role: "Barangay Treasurer",   note: "Payments and fees" },
  { email: "omar@demo.test",  name: "Omar Bautista",  role: "Barangay Official",    note: "Concerns and community figures" },
  { email: "ada@demo.test",   name: "Ada Villanueva", role: "Administrator",        note: "Everything, including accounts and the log" },
  { email: "pedro@demo.test", name: "Pedro Ramos",    role: "New resident",         note: "Signed up, waiting for verification" }
];

const DB_KEY = "bf_demo_db";
const DAY = 86400e3;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const ago = (days, hours = 0) => iso(days * DAY + hours * 3600e3);
const manilaDate = (offsetDays = 0) => new Date(Date.now() + 8 * 3600e3 + offsetDays * DAY).toISOString().slice(0, 10);
const weekdayAhead = (n) => { let d = n; while ([0, 6].includes(new Date(manilaDate(d) + "T00:00:00Z").getUTCDay())) d++; return manilaDate(d); };
const weekdayBack = (n) => { let d = -n; while ([0, 6].includes(new Date(manilaDate(d) + "T00:00:00Z").getUTCDay())) d--; return manilaDate(d); };

function build() {
  const t0 = new Date().toISOString();
  const year = new Date(Date.now() + 8 * 3600e3).getUTCFullYear();

  // ---- accounts ----
  const people = [
    ["u1", "maria@demo.test", "Maria Santos", "resident", "active", "09171234567"], ["u2", "pedro@demo.test", "Pedro Ramos", "resident", "pending", null],
    ["u3", "ana@demo.test", "Ana Cruz", "secretary", "active", null], ["u4", "tom@demo.test", "Tom Reyes", "treasurer", "active", null],
    ["u5", "omar@demo.test", "Omar Bautista", "official", "active", null], ["u6", "ada@demo.test", "Ada Villanueva", "admin", "active", null],
    ["u7", "jose@demo.test", "Jose Garcia", "resident", "active", "09189876543"]
  ];
  const users = people.map(([id, email]) => ({ id, email, password: DEMO_PASSWORD, confirmed: true }));
  const profiles = people.map(([id, email, full_name, role, status, phone]) => ({ id, email, full_name, phone, role, status, created_at: ago(120) }));

  // ---- residents (invented) ----
  const first = ["Ana", "Ben", "Carla", "Dante", "Elena", "Felix", "Gina", "Hector", "Irma", "Jun", "Kristine", "Leo", "Mila", "Nico", "Oscar", "Paz", "Quin", "Rosa", "Sam", "Tessa", "Uly", "Vina", "Wilma", "Xander", "Yna", "Zeny"];
  const last = ["Aquino", "Bautista", "Castro", "Dizon", "Estrada", "Flores", "Gomez", "Hernandez", "Ignacio", "Javier", "Lim", "Morales", "Navarro", "Ocampo", "Pascual", "Quiambao", "Ramirez", "Salazar", "Tolentino", "Uy", "Valdez", "Yap"];
  const streets = ["Mabini St", "Rizal Ave", "Luna St", "Bonifacio St", "Quezon Rd", "Del Pilar St", "Jacinto St"];
  const ages = [3, 8, 12, 15, 17, 19, 22, 25, 28, 31, 34, 36, 39, 42, 45, 48, 52, 55, 58, 61, 66, 70, 74, 79, 83, 27, 33, 44, 5, 21];
  const residents = [
    { id: "r1", profile_id: "u1", first_name: "Maria", middle_name: "Lopez", last_name: "Santos", suffix: null, birthdate: `${year - 29}-07-21`, sex: "female", civil_status: "single", contact_number: "09171234567", occupation: "Teacher", purok: "Purok 3", street_address: "12 Mabini St", residency_since: `${year - 29}-07-21`, status: "active", household_id: "h3", is_household_head: true },
    { id: "r2", profile_id: null, first_name: "Pedro", middle_name: null, last_name: "Ramos", suffix: null, birthdate: `${year - 36}-05-05`, sex: "male", civil_status: "married", contact_number: "09170000001", occupation: "Driver", purok: "Purok 2", street_address: "8 Luna St", residency_since: `${year - 10}-01-15`, status: "active", household_id: "h2", is_household_head: true },
    { id: "r3", profile_id: "u7", first_name: "Jose", middle_name: null, last_name: "Garcia", suffix: null, birthdate: `${year - 41}-02-14`, sex: "male", civil_status: "married", contact_number: "09189876543", occupation: "Carpenter", purok: "Purok 1", street_address: "5 Rizal Ave", residency_since: `${year - 20}-03-01`, status: "active", household_id: "h1", is_household_head: true }
  ];
  for (let i = 0; i < 30; i++) {
    const age = ages[i % ages.length], purok = "Purok " + (1 + (i % 5));
    residents.push({ id: "r" + (4 + i), profile_id: null, first_name: first[i % first.length], middle_name: i % 3 === 0 ? last[(i + 5) % last.length] : null, last_name: last[(i * 3) % last.length], suffix: i % 11 === 0 ? "Jr." : null,
      birthdate: `${year - age}-${String(1 + (i * 5) % 12).padStart(2, "0")}-${String(3 + (i * 7) % 24).padStart(2, "0")}`, sex: i % 2 ? "male" : "female", civil_status: age < 20 ? "single" : ["single", "married", "married", "widowed", "separated"][i % 5],
      contact_number: null, occupation: age < 18 ? "Student" : ["Vendor", "Farmer", "Office worker", "Tricycle driver", "Retired", "Housekeeper"][i % 6], purok, street_address: `${10 + i} ${streets[i % streets.length]}`,
      residency_since: `${year - Math.min(age, 15)}-01-01`, status: i === 7 ? "inactive" : i === 19 ? "transferred" : i === 25 ? "deceased" : "active", household_id: "h" + (1 + (i % 5)), is_household_head: i % 6 === 0 });
  }
  const households = [1, 2, 3, 4, 5].map(n => ({ id: "h" + n, household_no: "HH-00" + n, purok: "Purok " + n, street_address: `${n} ${streets[n]} (sample)` }));

  // ---- services ----
  const body = (what) => `TO WHOM IT MAY CONCERN:\n\nThis is to certify that {{full_name}}, a resident of {{address}}, ${what}\n\nThis certification is issued upon request for the purpose of: {{purpose}}.\n\nIssued on {{date_issued}} at {{barangay_name}}. Reference No. {{reference_no}}.`;
  const document_types = [
    { id: "dt1", code: "barangay_clearance", name: "Barangay Clearance", description: "For employment, local transactions, and other official requirements.", fee: 50, processing_days: 2, is_active: true, template_body: body("is known to this office and has no pending record on file as of the date of issuance.") },
    { id: "dt2", code: "certificate_of_residency", name: "Certificate of Residency", description: "Proof of current residence within the barangay.", fee: 30, processing_days: 2, is_active: true, template_body: body("is a resident of this barangay.") },
    { id: "dt3", code: "certificate_of_indigency", name: "Certificate of Indigency", description: "Certification for qualified residents seeking assistance. Subject to review.", fee: 0, processing_days: 3, is_active: true, template_body: body("has been assessed by this office as belonging to a household in need of assistance.") },
    { id: "dt4", code: "business_clearance", name: "Barangay Business Clearance", description: "Clearance for operating a business within the barangay.", fee: 100, processing_days: 3, is_active: true, template_body: body("is cleared by this barangay to operate a business at the stated address.") }
  ];
  const typeOf = Object.fromEntries(document_types.map(t => [t.id, t]));

  // ---- requests: [days ago, type, status, resident, purpose] ----
  const specs = [
    [78, "dt1", "released", "r1", "Job application"], [64, "dt2", "released", "r3", "School enrolment"], [51, "dt1", "released", "r3", "Loan requirement"], [43, "dt3", "released", "r1", "Scholarship application"],
    [33, "dt1", "released", "r1", "Employment requirement"], [26, "dt4", "released", "r3", "Opening a sari-sari store"], [20, "dt2", "rejected", "r3", "Bank account"], [14, "dt1", "cancelled", "r1", "Passport appointment"],
    [9, "dt1", "approved", "r1", "Licence renewal"], [6, "dt4", "approved", "r3", "Business permit renewal"], [4, "dt2", "under_review", "r1", "Utility connection"], [1, "dt1", "submitted", "r3", "Employment requirement"], [0.2, "dt3", "submitted", "r1", "Medical assistance"]
  ];
  const document_requests = [], request_status_history = [], payments = [], audit_log = [];
  let n = 0, payN = 0, aud = 0;
  const log = (actor, action, table, record, details, days) => audit_log.push({ id: ++aud, actor_id: actor, action, table_name: table, record_id: record, details, created_at: ago(days) });
  specs.forEach(([days, type, status, rid, purpose], i) => {
    n++;
    const id = "q" + n, owner = rid === "r1" ? "u1" : "u7", ref = `BF-${year}-${String(n).padStart(4, "0")}`, fee = typeOf[type].fee, created = ago(days);
    const decided = ["approved", "released", "rejected"].includes(status);
    const remarks = status === "rejected" ? "Please bring a valid ID and request again." : status === "approved" ? "Approved. Pay at the treasurer, then pick it up." : status === "released" ? "Approved. Ready for pickup." : null;
    document_requests.push({ id, reference_no: ref, resident_id: rid, requested_by: owner, document_type_id: type, purpose, pickup_preference: "pickup", fee_amount: fee, status, staff_remarks: remarks,
      reviewed_by: decided || status === "under_review" ? "u3" : null, created_at: created, released_at: status === "released" ? ago(days - 1.5) : null });
    request_status_history.push({ id: "h" + id + "a", request_id: id, from_status: null, to_status: "submitted", remarks: null, created_at: created });
    log(owner, "request.submitted", "document_requests", id, { status: "submitted" }, days);
    if (["under_review", "approved", "released", "rejected"].includes(status)) request_status_history.push({ id: "h" + id + "b", request_id: id, from_status: "submitted", to_status: "under_review", remarks: null, created_at: ago(days - 0.2) });
    if (decided) { request_status_history.push({ id: "h" + id + "c", request_id: id, from_status: "under_review", to_status: status === "rejected" ? "rejected" : "approved", remarks, created_at: ago(days - 0.4 - (i % 3) * 0.3) }); log("u3", "request.status", "document_requests", id, { from: "under_review", to: status === "rejected" ? "rejected" : "approved" }, days - 0.4); }
    if (status === "released") {
      request_status_history.push({ id: "h" + id + "d", request_id: id, from_status: "approved", to_status: "released", remarks: null, created_at: ago(days - 1.5) });
      if (fee > 0) { payN++; payments.push({ id: "p" + payN, reference_no: `PAY-${year}-${String(payN).padStart(4, "0")}`, request_id: id, resident_id: rid, payer_name: rid === "r1" ? "Maria Santos" : "Jose Garcia", service_name: typeOf[type].name, description: `${typeOf[type].name} fee (${ref})`, amount: fee, method: payN % 3 === 0 ? "gcash_manual" : "cash", transaction_ref: payN % 3 === 0 ? "GC" + (884400 + payN) : null, or_number: String(12300 + payN).padStart(7, "0"), status: "recorded", paid_at: ago(days - 1.2), recorded_by: "u4", void_reason: null, voided_at: null }); log("u4", "payment.recorded", "payments", "p" + payN, { amount: fee }, days - 1.2); }
      log("u3", "request.status", "document_requests", id, { from: "approved", to: "released" }, days - 1.5);
    }
    if (status === "cancelled") request_status_history.push({ id: "h" + id + "e", request_id: id, from_status: "submitted", to_status: "cancelled", remarks: null, created_at: ago(days - 0.5) });
  });
  payN++; payments.push({ id: "p" + payN, reference_no: `PAY-${year}-${String(payN).padStart(4, "0")}`, request_id: null, resident_id: "r5", payer_name: "Ben Castro", service_name: null, description: "Barangay ID fee", amount: 60, method: "cash", transaction_ref: null, or_number: "0012399", status: "voided", paid_at: ago(12), recorded_by: "u4", void_reason: "Entered twice by mistake", voided_at: ago(12) });
  payN++; payments.push({ id: "p" + payN, reference_no: `PAY-${year}-${String(payN).padStart(4, "0")}`, request_id: null, resident_id: "r6", payer_name: "Carla Dizon", service_name: null, description: "Cedula", amount: 55.5, method: "cash", transaction_ref: null, or_number: "0012400", status: "recorded", paid_at: ago(3), recorded_by: "u4", void_reason: null, voided_at: null });
  log("u4", "payment.voided", "payments", "p" + (payN - 1), { amount: 60 }, 12); log("u6", "account.changed", "profiles", "u3", { role_from: "resident", role_to: "secretary", status_from: "pending", status_to: "active" }, 100);
  log("u3", "resident.export", "client", null, { count: 33 }, 8);

  // ---- concerns: [days, category, status, owner, location, description] ----
  const cs = [
    [40, "infrastructure", "resolved", "u7", "Rizal Ave near the chapel", "The drainage cover is broken and dangerous at night."], [31, "sanitation", "resolved", "u1", "Purok 3 creek", "Garbage has not been collected for a week."],
    [18, "noise", "dismissed", "u7", "Purok 1", "Loud music every night until 2 AM."], [11, "peace_and_order", "in_progress", "u1", "Mabini St corner", "Groups of youth drinking and shouting late at night."],
    [8, "public_facilities", "in_progress", "u7", "Basketball court", "Two lights at the covered court are not working."], [5, "sanitation", "under_review", "u1", "Purok 3", "Stray dogs are tearing open garbage bags."],
    [2, "infrastructure", "submitted", "u7", "Luna St", "A large pothole near the school gate."], [0.5, "noise", "submitted", "u1", "Purok 3", "Karaoke past 11 PM on weeknights."]
  ];
  const concerns = [], concern_updates = [];
  cs.forEach(([days, category, status, owner, location, description], i) => {
    const id = "k" + (i + 1), resolved = status === "resolved";
    concerns.push({ id, reference_no: `CN-${year}-${String(i + 1).padStart(4, "0")}`, submitted_by: owner, category, location, description, status, assigned_to: ["in_progress", "resolved", "under_review"].includes(status) ? "u5" : null,
      resolution_notes: resolved ? "Addressed by the barangay maintenance team." : null, resolved_at: resolved ? ago(days - 5) : null, created_at: ago(days) });
    log(owner, "concern.submitted", "concerns", id, {}, days);
    if (["in_progress", "resolved"].includes(status)) {
      concern_updates.push({ id: "n" + id + "a", concern_id: id, author_id: "u5", note: "We have inspected the location and scheduled the work.", is_internal: false, created_at: ago(days - 1) });
      concern_updates.push({ id: "n" + id + "b", concern_id: id, author_id: "u5", note: "Coordinate with the engineer's office before the next barangay meeting.", is_internal: true, created_at: ago(days - 1.2) });
      log("u5", "concern.updated", "concerns", id, { status_from: "submitted", status_to: status }, days - 1);
    }
  });
  const notifications = [
    { id: "nt1", user_id: "u1", title: "Request update: Barangay Clearance", body: `Request BF-${year}-0009 is now approved.`, link_view: "requests", is_read: false, created_at: ago(1.2) },
    { id: "nt2", user_id: "u1", title: "Concern update", body: `Your concern CN-${year}-0004 is now in progress.`, link_view: "concerns", is_read: false, created_at: ago(2) },
    { id: "nt3", user_id: "u1", title: "Request update: Certificate of Residency", body: `Request BF-${year}-0011 is now under review.`, link_view: "requests", is_read: true, created_at: ago(3) },
    { id: "nt4", user_id: "u7", title: "Request update: Barangay Business Clearance", body: `Request BF-${year}-0010 is now approved.`, link_view: "requests", is_read: false, created_at: ago(5) }
  ];

  // ---- appointments ----
  const svc = [{ id: "s1", name: "Document release / pickup", is_active: true }, { id: "s2", name: "Barangay clearance inquiry", is_active: true }, { id: "s3", name: "Community concern consultation", is_active: true }, { id: "s4", name: "Meeting with barangay personnel", is_active: true }];
  const ap = [
    [weekdayBack(21), "09:00:00", "s1", "completed", "u1"], [weekdayBack(15), "10:30:00", "s2", "completed", "u7"], [weekdayBack(10), "14:00:00", "s3", "no_show", "u1"], [weekdayBack(6), "08:30:00", "s1", "completed", "u7"],
    [weekdayBack(3), "15:00:00", "s4", "cancelled", "u1"], [weekdayAhead(2), "10:00:00", "s1", "confirmed", "u1"], [weekdayAhead(4), "13:30:00", "s2", "pending", "u1"], [weekdayAhead(3), "09:30:00", "s3", "pending", "u7"]
  ];
  const pad = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0") + ":00";
  const appointments = ap.map(([date, start, service_id, status, owner], i) => {
    const [h, m] = start.split(":").map(Number);
    return { id: "ap" + (i + 1), reference_no: `APPT-${year}-${String(i + 1).padStart(4, "0")}`, booked_by: owner, service_id, appointment_date: date, start_time: start, end_time: pad(h * 60 + m + 30), status,
      notes: i === 0 ? "Bringing my valid ID" : null, staff_remarks: null, handled_by: ["completed", "no_show", "confirmed", "cancelled"].includes(status) ? "u3" : null, created_at: ago(25 - i) };
  });
  const office_hours = [0, 1, 2, 3, 4, 5, 6].map(d => ({ weekday: d, is_open: d >= 1 && d <= 5, open_time: "08:00:00", close_time: "17:00:00", break_start: "12:00:00", break_end: "13:00:00" }));

  // ---- announcements ----
  const announcements = [
    { id: "a1", title: "Barangay clean-up drive this Saturday", body: "Join your neighbours for the monthly clean-up.\nAssembly starts at 7:00 AM at the barangay hall. Gloves and bags will be provided.", category: "event", status: "published", publish_at: ago(2), expires_at: null, created_by: "u3", created_at: ago(2) },
    { id: "a2", title: "Free anti-rabies vaccination for pets", body: "Bring your dogs and cats to the covered court from 8 AM to 12 NN. Please keep pets leashed or in carriers.", category: "health", status: "published", publish_at: ago(6), expires_at: iso(-14 * DAY), created_by: "u3", created_at: ago(6) },
    { id: "a3", title: "Office hours during the fiesta week", body: "The barangay hall will be closed on the fiesta holiday. Online requests are still accepted and will be processed after the holiday.", category: "notice", status: "published", publish_at: ago(9), expires_at: null, created_by: "u3", created_at: ago(9) },
    { id: "a4", title: "Water interruption (draft)", body: "Draft notice, not yet visible to residents.", category: "public_service", status: "draft", publish_at: null, expires_at: null, created_by: "u3", created_at: ago(1) },
    { id: "a5", title: "Last month's vaccination schedule", body: "This announcement has expired.", category: "health", status: "published", publish_at: ago(60), expires_at: ago(30), created_by: "u3", created_at: ago(60) }
  ];

  return {
    users, profiles, residents, households, document_types, document_requests, request_status_history, concerns, concern_updates, attachments: [], uploads: [],
    announcements, notifications, appointment_services: svc, appointment_settings: [{ id: true, slot_minutes: 30, max_per_slot: 2, max_advance_days: 30, min_notice_hours: 2, max_active_per_user: 3 }],
    office_hours, office_closures: [{ closure_date: weekdayAhead(18), reason: "Barangay fiesta (sample holiday)" }], appointments, payments, audit_log,
    counters: { req: n, con: cs.length, ap: ap.length, pay: payN }, signups: [], resets: [], failTable: null, failUpload: false, failAttachmentRow: false, createdAt: t0
  };
}

// Creates the demo data the first time (or after a reset). Existing demo data is left alone.
export function ensureDemoData() {
  if (!localStorage.getItem(DB_KEY)) localStorage.setItem(DB_KEY, JSON.stringify(build()));
}
