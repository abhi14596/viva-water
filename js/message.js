import { shortDate } from "./dates.js";
import { cans, dayStatus, ledger, phoneDigits, totals } from "./water.js";

/** Message about one day's delivery, with counts as they stood at the end of that day. */
export function dayMessage(customer, date) {
  const day = dayStatus(customer, date);
  if (day.kind !== "visited") throw new Error(`No delivery on ${date}`);
  const upToDate = { ...customer, entries: customer.entries.filter((e) => e.date <= date) };
  return [
    `VIVA Water: ${cans(day.delivered)} delivered on ${shortDate(date)}.`,
    `Empties returned: ${day.empties}.`,
    `Cans with you: ${ledger(upToDate).at(-1).withCustomer}.`,
    `Total this month: ${cans(totals([upToDate], date.slice(0, 7)).delivered)}.`,
  ].join(" ");
}

export const whatsappUrl = (phone, text) =>
  `https://wa.me/${phoneDigits(phone)}?text=${encodeURIComponent(text)}`;
