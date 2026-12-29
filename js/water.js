// Delivery rules. Functions return new customers and never change their input.
// Cans with a customer are always calculated, never stored.
import { isDate } from "./dates.js";

/**
 * @typedef {{id: string, date: string, delivered: number, empties: number, cancelled: boolean}} Entry
 * @typedef {{id: string, name: string, phone: string, area: string, usual: number, opening: number,
 *   paused: boolean, entries: Entry[], skips: string[]}} Customer
 *   `opening` is the cans they already had before the first entry; `skips` are "no need" dates.
 */

/** A problem the user can fix; its message is shown on screen. */
export class AppError extends Error {}

const MAX_CANS = 1000;

export const cans = (count) => `${count.toLocaleString("en-IN")} ${count === 1 ? "can" : "cans"}`;

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function requireCount(value, label, min = 0) {
  if (!Number.isInteger(value) || value < min || value > MAX_CANS) {
    throw new AppError(`${label} must be a whole number from ${min} to ${MAX_CANS}.`);
  }
  return value;
}

function requirePastDate(date, today) {
  if (!isDate(date)) throw new AppError("Enter a valid date.");
  if (date > today) throw new AppError("The date can't be in the future.");
}

/** Digits for calls and WhatsApp, adding India's 91 to a 10-digit number. */
export function phoneDigits(phone) {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

function checkDetails({ name, phone, area, usual, opening }) {
  const clean = { name: String(name ?? "").trim(), phone: String(phone ?? "").trim(), area: String(area ?? "").trim() };
  if (!clean.name) throw new AppError("Enter the customer's name.");
  if (!/^\d{11,15}$/.test(phoneDigits(clean.phone))) throw new AppError("Enter a contact number with 10 digits.");
  requireCount(usual, "Usual cans", 1);
  requireCount(opening, "Cans already with them");
  return { ...clean, usual, opening };
}

const activeEntries = (customer) => customer.entries.filter((e) => !e.cancelled);

/** Counted entries in date order, with the cans left with the customer after each. */
export function ledger(customer) {
  let withCustomer = customer.opening;
  return activeEntries(customer)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((entry) => {
      withCustomer += entry.delivered - entry.empties;
      return { entry, withCustomer };
    });
}

/** Rejects a history in which more empties came back than the customer had. */
function checked(customer) {
  const wrong = ledger(customer).find((row) => row.withCustomer < 0);
  if (wrong) {
    const [, month, day] = wrong.entry.date.split("-").map(Number);
    throw new AppError(`That makes more empties returned than the customer had on ${day}/${month}.`);
  }
  return customer;
}

export const createCustomer = (details) =>
  ({ id: newId(), ...checkDetails(details), paused: false, entries: [], skips: [] });

export const updateCustomer = (customer, details) => checked({ ...customer, ...checkDetails(details) });

export const cansWith = (customer) => ledger(customer).at(-1)?.withCustomer ?? customer.opening;

export function addDelivery(customer, { date, delivered, empties }, today) {
  requirePastDate(date, today);
  requireCount(delivered, "Cans delivered");
  requireCount(empties, "Empties returned");
  if (delivered + empties === 0) throw new AppError("Enter at least one can delivered or returned.");
  return checked({
    ...customer,
    entries: [...customer.entries, { id: newId(), date, delivered, empties, cancelled: false }],
    skips: customer.skips.filter((d) => d !== date),
  });
}

export const cancelDelivery = (customer, entryId) => checked({
  ...customer,
  entries: customer.entries.map((e) => (e.id === entryId ? { ...e, cancelled: true } : e)),
});

/** Totals for one customer over a day ("2026-12-29") or a month ("2026-12"). */
function sumFor(customer, period) {
  const entries = activeEntries(customer).filter((e) => e.date.startsWith(period));
  return {
    visits: entries.length,
    delivered: entries.reduce((sum, e) => sum + e.delivered, 0),
    empties: entries.reduce((sum, e) => sum + e.empties, 0),
  };
}

/** @returns {{kind: "visited", delivered: number, empties: number} | {kind: "skipped" | "waiting"}} */
export function dayStatus(customer, date) {
  const { visits, delivered, empties } = sumFor(customer, date);
  if (visits > 0) return { kind: "visited", delivered, empties };
  return { kind: customer.skips.includes(date) ? "skipped" : "waiting" };
}

/** Marks "no need today". */
export function addSkip(customer, date) {
  if (dayStatus(customer, date).kind === "visited") throw new AppError("Cans were already recorded that day.");
  return { ...removeSkip(customer, date), skips: [...customer.skips.filter((d) => d !== date), date] };
}

export const removeSkip = (customer, date) =>
  ({ ...customer, skips: customer.skips.filter((d) => d !== date) });

/** Totals over a day or month, with a row for each customer visited. */
export function totals(customers, period) {
  const rows = customers.map((customer) => ({ customer, ...sumFor(customer, period) }))
    .filter((row) => row.visits > 0);
  return {
    rows,
    delivered: rows.reduce((sum, r) => sum + r.delivered, 0),
    empties: rows.reduce((sum, r) => sum + r.empties, 0),
  };
}

/** Matches name, area or any part of the phone number. */
export function findCustomers(customers, query) {
  const text = query.trim().toLowerCase();
  const digits = /^[\d\s+-]+$/.test(text) ? text.replace(/\D/g, "") : "";
  return customers.filter((c) => c.name.toLowerCase().includes(text) || c.area.toLowerCase().includes(text)
    || (digits !== "" && phoneDigits(c.phone).includes(digits)));
}

/** Rebuilds a customer from untrusted data, throwing if anything is inconsistent. */
export function parseCustomer(data) {
  if (typeof data?.id !== "string" || !data.id || typeof data.paused !== "boolean"
    || !Array.isArray(data.entries) || !Array.isArray(data.skips) || !data.skips.every(isDate)) {
    throw new AppError("Customer record is incomplete.");
  }
  const ids = new Set();
  const entries = data.entries.map((e) => {
    if (typeof e?.id !== "string" || !e.id || ids.has(e.id) || !isDate(e.date) || typeof e.cancelled !== "boolean") {
      throw new AppError("Delivery record is incomplete.");
    }
    ids.add(e.id);
    return {
      id: e.id, date: e.date, delivered: requireCount(e.delivered, "Cans delivered"),
      empties: requireCount(e.empties, "Empties returned"), cancelled: e.cancelled,
    };
  });
  return checked({ id: data.id, ...checkDetails(data), paused: data.paused, entries, skips: [...data.skips] });
}
