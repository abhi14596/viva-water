import { cansWith, ledger } from "./water.js";
import { workbook } from "./xlsx.js";

/** Excel workbook with a customer list and every delivery, cancelled ones included. */
export function excelReport(customers) {
  const list = [["Name", "Phone", "Area", "Usual cans", "Cans with customer", "Status"]];
  const deliveries = [["Name", "Phone", "Area", "Date", "Delivered", "Empties", "Cans with customer", "Status"]];
  for (const c of customers) {
    list.push([c.name, c.phone, c.area, c.usual, cansWith(c), c.paused ? "Paused" : "Active"]);
    const add = (e, withCustomer, status) => deliveries.push(
      [c.name, c.phone, c.area, e.date, e.delivered, e.empties, withCustomer, status]);
    for (const row of ledger(c)) add(row.entry, row.withCustomer, "Delivered");
    for (const e of c.entries) if (e.cancelled) add(e, null, "Cancelled");
  }
  return workbook([{ name: "Customers", rows: list }, { name: "Deliveries", rows: deliveries }]);
}
