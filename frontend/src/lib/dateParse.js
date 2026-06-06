// Parses Romanian / numeric dates from leave request strings.
// Used to determine if a leave is currently active (today within range)
// or has expired (today past end).

const RO_MONTHS = {
  ianuarie: 0, ian: 0,
  februarie: 1, feb: 1,
  martie: 2, mar: 2,
  aprilie: 3, apr: 3,
  mai: 4,
  iunie: 5, iun: 5,
  iulie: 6, iul: 6,
  august: 7, aug: 7,
  septembrie: 8, sept: 8, sep: 8,
  octombrie: 9, oct: 9,
  noiembrie: 10, noi: 10, nov: 10,
  decembrie: 11, dec: 11,
};

const stripDiacritics = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

// Try to match patterns like:
//  "6/4/2026", "06.04.2026", "6-4-26"     (numeric)
//  "6 iunie 2026", "6 iun", "15 Martie"   (Romanian text month, year optional)
// Returns an array of Date objects found (in input order).
export function extractDates(input) {
  if (!input || typeof input !== "string") return [];
  const text = stripDiacritics(input);
  const dates = [];
  const seen = new Set();

  const pushDate = (d, key) => {
    if (!d || isNaN(d.getTime())) return;
    if (seen.has(key)) return;
    seen.add(key);
    dates.push(d);
  };

  // 1) Numeric d/m/y, d.m.y, d-m-y (assume DD/MM/YYYY — Romanian convention)
  const numericRe = /\b(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?\b/g;
  let m;
  const currentYear = new Date().getFullYear();
  while ((m = numericRe.exec(text)) !== null) {
    let day = parseInt(m[1], 10);
    let month = parseInt(m[2], 10) - 1;
    let yearRaw = m[3];
    let year;
    if (yearRaw === undefined) {
      year = currentYear;
    } else {
      year = parseInt(yearRaw, 10);
      if (year < 100) year += 2000;
    }
    // Validate
    if (month < 0 || month > 11 || day < 1 || day > 31) continue;
    const d = new Date(year, month, day);
    pushDate(d, `n-${year}-${month}-${day}`);
  }

  // 2) Romanian text: "6 iunie 2026", "15 martie", "6 iun 2026"
  const monthNames = Object.keys(RO_MONTHS).sort((a, b) => b.length - a.length).join("|");
  const textRe = new RegExp(`\\b(\\d{1,2})\\s+(${monthNames})(?:\\s+(\\d{2,4}))?\\b`, "g");
  while ((m = textRe.exec(text)) !== null) {
    const day = parseInt(m[1], 10);
    const month = RO_MONTHS[m[2]];
    let yearRaw = m[3];
    let year;
    if (yearRaw === undefined) {
      year = currentYear;
    } else {
      year = parseInt(yearRaw, 10);
      if (year < 100) year += 2000;
    }
    if (month === undefined || day < 1 || day > 31) continue;
    const d = new Date(year, month, day);
    pushDate(d, `t-${year}-${month}-${day}`);
  }

  return dates.sort((a, b) => a.getTime() - b.getTime());
}

// Returns { start, end } as Date objects for a leave request, or null if unparseable.
// Combines candidates from both `data_invoirii` and `perioada`.
// Also tries to extract times (HH:MM) and attach them to start/end.
export function getLeaveRange(leave) {
  if (!leave) return null;
  const combined = `${leave.data_invoirii || ""} ${leave.perioada || ""}`;
  const dates = extractDates(combined);
  if (dates.length === 0) return null;

  let start = dates[0];
  let end = dates.length === 1 ? new Date(dates[0]) : dates[dates.length - 1];

  // Extract all HH:MM patterns and pair them with start/end if possible.
  const timeRe = /\b(\d{1,2}):(\d{2})\b/g;
  const times = [];
  let m;
  while ((m = timeRe.exec(combined)) !== null) {
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      times.push({ h, m: min });
    }
  }

  if (times.length >= 1) {
    // First time → start time
    start = new Date(start);
    start.setHours(times[0].h, times[0].m, 0, 0);
  }
  if (times.length >= 2) {
    // Last time → end time
    const last = times[times.length - 1];
    end = new Date(end);
    end.setHours(last.h, last.m, 0, 0);
  } else if (times.length === 1 && dates.length === 1) {
    // Single date with single time — treat as point-in-time, end = same as start
    end = new Date(start);
  } else {
    // No end time found — leave end at end-of-day so it expires only after the day passes
    end = new Date(end);
    end.setHours(23, 59, 59, 999);
  }

  return { start, end };
}

// Status against current date/time:
//  - "upcoming" : start is in the future
//  - "active"   : now is between start and end
//  - "expired"  : end is in the past
//  - null       : cannot parse
export function getLeaveStatus(leave) {
  const range = getLeaveRange(leave);
  if (!range) return null;
  const now = new Date();
  if (now.getTime() < range.start.getTime()) return "upcoming";
  if (now.getTime() > range.end.getTime()) return "expired";
  return "active";
}
