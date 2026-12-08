// Date, time and office-hours helpers. All times are Philippine time (Asia/Manila).
// These functions only calculate; they never touch the page, so they are easy to test.

const TZ = "Asia/Manila";
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// Today's date, weekday (0 = Sunday) and minutes since midnight, in Manila.
export function manilaParts(now = new Date()) {
  const parts = {};
  new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(now).forEach(p => { parts[p.type] = p.value; });
  return {
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: WEEKDAY_INDEX[parts.weekday],
    minutes: Number(parts.hour) * 60 + Number(parts.minute)
  };
}

// "13:30:00" -> "1:30 PM"
export function formatTime12(timeStr) {
  const [h, m] = String(timeStr).split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function timeToMinutes(timeStr) {
  const [h, m] = String(timeStr).split(":").map(Number);
  return h * 60 + m;
}

// "2026-11-27" -> a Date at UTC midnight, so the day never shifts with the viewer's time zone.
function dateFromStr(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDateLong(dateStr) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" })
    .format(dateFromStr(dateStr));
}

export function formatDateShort(isoOrDateStr) {
  const d = isoOrDateStr.length === 10 ? dateFromStr(isoOrDateStr) : new Date(isoOrDateStr);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: isoOrDateStr.length === 10 ? "UTC" : TZ, month: "short", day: "numeric", year: "numeric"
  }).format(d);
}

export function formatDateTime(iso) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit"
  }).format(new Date(iso));
}

export function dayAndMonth(isoOrDateStr) {
  const d = isoOrDateStr.length === 10 ? dateFromStr(isoOrDateStr) : new Date(isoOrDateStr);
  const tz = isoOrDateStr.length === 10 ? "UTC" : TZ;
  return {
    day: new Intl.DateTimeFormat("en-US", { timeZone: tz, day: "2-digit" }).format(d),
    month: new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short" }).format(d).toUpperCase()
  };
}

// Counts working days (Mon-Fri). Public holidays are not known, so this is only an estimate.
export function addBusinessDays(isoString, days) {
  const start = manilaParts(new Date(isoString)).dateStr;
  const d = dateFromStr(start);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return d.toISOString().slice(0, 10);
}

// Earliest and latest bookable dates for the date picker.
export function bookingRange(maxAdvanceDays, now = new Date()) {
  const today = manilaParts(now).dateStr;
  const max = dateFromStr(today);
  max.setUTCDate(max.getUTCDate() + maxAdvanceDays);
  return { min: today, max: max.toISOString().slice(0, 10) };
}

// hoursRows: [{ weekday, is_open, open_time, close_time, break_start, break_end }]
// closures:  [{ closure_date, reason }]
export function isOfficeOpen(hoursRows, closures, now = new Date()) {
  const { dateStr, weekday, minutes } = manilaParts(now);
  if (closures.some(c => c.closure_date === dateStr)) return false;
  const h = hoursRows.find(r => r.weekday === weekday);
  if (!h || !h.is_open) return false;
  if (minutes < timeToMinutes(h.open_time) || minutes >= timeToMinutes(h.close_time)) return false;
  if (h.break_start && minutes >= timeToMinutes(h.break_start) && minutes < timeToMinutes(h.break_end)) return false;
  return true;
}

// Why can't someone book on this date? "" means the day itself is fine.
export function closedReason(dateStr, hoursRows, closures) {
  const closure = closures.find(c => c.closure_date === dateStr);
  if (closure) return `The barangay office is closed on that date (${closure.reason}).`;
  const h = hoursRows.find(r => r.weekday === dateFromStr(dateStr).getUTCDay());
  if (!h || !h.is_open) return "The barangay office is closed on that day. Please pick another date.";
  return "";
}

// Turns the weekly schedule into readable text, e.g. "Mon – Fri, 8:00 AM – 5:00 PM".
export function describeOfficeHours(hoursRows) {
  const open = hoursRows.filter(r => r.is_open).sort((a, b) => a.weekday - b.weekday);
  if (open.length === 0) return { hoursText: "Closed", breakText: "" };

  const signature = r => `${r.open_time}|${r.close_time}`;
  const groups = [];
  open.forEach(r => {
    const last = groups[groups.length - 1];
    if (last && signature(last.rows[last.rows.length - 1]) === signature(r)
        && last.rows[last.rows.length - 1].weekday === r.weekday - 1) {
      last.rows.push(r);
    } else {
      groups.push({ rows: [r] });
    }
  });
  const hoursText = groups.map(g => {
    const first = g.rows[0], last = g.rows[g.rows.length - 1];
    const days = g.rows.length === 1 ? DAY_NAMES[first.weekday] : `${DAY_NAMES[first.weekday]} – ${DAY_NAMES[last.weekday]}`;
    return `${days}, ${formatTime12(first.open_time)} – ${formatTime12(first.close_time)}`;
  }).join("; ");

  const breaks = new Set(open.map(r => r.break_start ? `${r.break_start}|${r.break_end}` : "none"));
  let breakText = "";
  if (breaks.size === 1 && !breaks.has("none")) {
    breakText = `${formatTime12(open[0].break_start)} – ${formatTime12(open[0].break_end)}`;
  } else if (breaks.size === 1) {
    breakText = "No break";
  } else {
    breakText = "Varies by day";
  }
  return { hoursText, breakText };
}

// Is an appointment (date + start time) still ahead of us, in Manila time?
export function isUpcoming(dateStr, timeStr, now = new Date()) {
  const today = manilaParts(now);
  if (dateStr !== today.dateStr) return dateStr > today.dateStr;
  return timeToMinutes(timeStr) > today.minutes;
}

// ---------- datetime-local inputs (always Philippine time) ----------
// "2026-11-28T09:30" (what the input holds) <-> an ISO timestamp.
export function fromManilaInput(value) {
  return value ? new Date(value + ":00+08:00").toISOString() : null;
}
export function toManilaInput(iso) {
  if (!iso) return "";
  const p = manilaParts(new Date(iso));
  const h = String(Math.floor(p.minutes / 60)).padStart(2, "0");
  const m = String(p.minutes % 60).padStart(2, "0");
  return `${p.dateStr}T${h}:${m}`;
}

// A date range (inclusive, Philippine days) as timestamps for a database filter:
// from the start of `fromStr` up to (not including) the start of the day after `toStr`.
export function manilaDayRange(fromStr, toStr) {
  const start = new Date(fromStr + "T00:00:00+08:00");
  const end = new Date(toStr + "T00:00:00+08:00");
  end.setUTCDate(end.getUTCDate() + 1);
  return { fromIso: start.toISOString(), toIso: end.toISOString() };
}
