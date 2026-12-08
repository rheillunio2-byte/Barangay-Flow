// Words and colours used for statuses and categories.

export const REQUEST_STATUS = {
  submitted:    { label: "Submitted", pill: "pill-review" },
  under_review: { label: "In review", pill: "pill-process" },
  approved:     { label: "Approved", pill: "pill-ready" },
  released:     { label: "Released", pill: "pill-ready" },
  rejected:     { label: "Not approved", pill: "pill-rejected" },
  cancelled:    { label: "Cancelled", pill: "pill-muted" }
};

export const CONCERN_STATUS = {
  submitted:    { label: "Received", pill: "pill-review" },
  under_review: { label: "Under review", pill: "pill-process" },
  in_progress:  { label: "In progress", pill: "pill-process" },
  resolved:     { label: "Resolved", pill: "pill-ready" },
  dismissed:    { label: "Closed", pill: "pill-muted" }
};

export const APPOINTMENT_STATUS = {
  pending:   { label: "Awaiting confirmation", pill: "pill-review" },
  confirmed: { label: "Confirmed", pill: "pill-ready" },
  declined:  { label: "Declined", pill: "pill-rejected" },
  cancelled: { label: "Cancelled", pill: "pill-muted" },
  completed: { label: "Completed", pill: "pill-muted" },
  no_show:   { label: "Missed", pill: "pill-muted" }
};

export const CONCERN_CATEGORIES = {
  infrastructure:    "Roads, drainage & infrastructure",
  sanitation:        "Waste management & sanitation",
  peace_and_order:   "Peace and order",
  noise:             "Noise complaint",
  public_facilities: "Public facilities",
  other:             "Other concern"
};

export const ANNOUNCEMENT_CATEGORIES = {
  general: "ANNOUNCEMENT", event: "COMMUNITY EVENT", health: "HEALTH NOTICE",
  safety: "SAFETY NOTICE", public_service: "PUBLIC SERVICE", notice: "OFFICIAL NOTICE"
};

export const PICKUP_LABELS = {
  pickup: "Pick up at the barangay hall",
  contact_for_delivery: "Contact me about delivery options"
};

export function formatPeso(amount) {
  const n = Number(amount);
  return n > 0 ? "₱" + n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "No fee";
}

export const SEX_LABELS = { male: "Male", female: "Female" };
export const CIVIL_LABELS = { single: "Single", married: "Married", widowed: "Widowed", separated: "Separated" };
export const RESIDENT_STATUS_LABELS = { active: "Active", transferred: "Transferred", deceased: "Deceased", inactive: "Inactive" };

// Names for entries in the activity log.
export const ACTION_LABELS = {
  "request.submitted": "Request submitted", "request.status": "Request status changed",
  "concern.submitted": "Concern submitted", "concern.updated": "Concern updated",
  "appointment.booked": "Appointment booked", "appointment.status": "Appointment status changed",
  "payment.recorded": "Payment recorded", "payment.voided": "Payment voided",
  "payment.print": "Payment record printed", "payment.export": "Payments exported",
  "account.changed": "Account role or status changed",
  "resident.insert": "Resident added", "resident.update": "Resident updated", "resident.delete": "Resident deleted",
  "resident.export": "Resident list exported", "resident.import": "Residents imported",
  "document.print": "Certificate printed", "report.export": "Report exported"
};
