// Dates are "YYYY-MM-DD" strings, so they compare and sort as plain text.
const DAY_MS = 86_400_000;

export function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

/** Today's date in the phone's own time zone. */
export function today() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(date, count) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** "2025-11-05" -> "5/11", as written in the passbook. */
export function shortDate(date) {
  const [, month, day] = date.split("-").map(Number);
  return `${day}/${month}`;
}

/** "2025-11-05" -> "5/11/2025". */
export const longDate = (date) => `${shortDate(date)}/${date.slice(0, 4)}`;
