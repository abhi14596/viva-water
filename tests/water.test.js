import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { needsBackup, readBackup, writeBackup } from "../js/backup.js";
import { dayMessage, whatsappUrl } from "../js/message.js";
import { excelReport } from "../js/report.js";
import {
  addDelivery, addSkip, cancelDelivery, cansWith, createCustomer, dayStatus, findCustomers,
  ledger, removeSkip, totals, updateCustomer,
} from "../js/water.js";

const T = "2026-12-29";
const details = { name: "Test Home", phone: "98765 43210", area: "Block A", usual: 2, opening: 2 };
const make = (over = {}) => createCustomer({ ...details, ...over });
const deliver = (c, delivered, empties = 0, date = T) => addDelivery(c, { date, delivered, empties }, T);

test("tracks cans still with the customer", () => {
  let c = deliver(make(), 2, 1, "2026-12-28");
  c = deliver(c, 3, 2);
  assert.equal(cansWith(c), 4);
  assert.deepEqual(ledger(c).map((r) => r.withCustomer), [3, 4]);
});

test("today's status: waiting, delivered, skipped", () => {
  const c = make();
  assert.equal(dayStatus(c, T).kind, "waiting");
  assert.deepEqual(dayStatus(deliver(deliver(c, 2), 1, 1), T), { kind: "visited", delivered: 3, empties: 1 });
  assert.equal(dayStatus(addSkip(c, T), T).kind, "skipped");
  assert.equal(dayStatus(removeSkip(addSkip(c, T), T), T).kind, "waiting");
});

test("a delivery replaces 'no need today', and a visited day can't be skipped", () => {
  const c = deliver(addSkip(make(), T), 1);
  assert.deepEqual(c.skips, []);
  assert.throws(() => addSkip(c, T), /already/);
});

test("refuses more empties than the customer has, at any point in time", () => {
  assert.throws(() => deliver(make(), 0, 3), /empties/);
  const c = deliver(make({ opening: 0 }), 5);
  assert.throws(() => deliver(c, 0, 1, "2026-12-28"), /empties/);
  assert.equal(cansWith(deliver(make({ opening: 0 }), 2, 2)), 0);
});

test("refuses bad numbers and dates", () => {
  for (const bad of [-1, 1.5, NaN, 1001]) assert.throws(() => deliver(make(), bad), /whole number/);
  assert.throws(() => deliver(make(), 0, 0), /at least/);
  assert.throws(() => deliver(make(), 1, 0, "2026-12-30"), /future/);
  assert.throws(() => deliver(make(), 1, 0, "2026-02-31"), /valid date/);
});

test("cancelled delivery stays but does not count, unless later empties need it", () => {
  let c = deliver(make({ opening: 0 }), 2);
  const [first] = c.entries;
  assert.equal(cansWith(cancelDelivery(c, first.id)), 0);
  assert.equal(cancelDelivery(c, first.id).entries.length, 1);
  c = deliver(c, 0, 2);
  assert.throws(() => cancelDelivery(c, first.id), /empties/);
});

test("customer details are checked", () => {
  assert.throws(() => make({ name: " " }), /name/);
  assert.throws(() => make({ phone: "" }), /10 digits/);
  assert.throws(() => make({ usual: 0 }), /whole number/);
  assert.throws(() => updateCustomer(deliver(make(), 0, 2), { ...details, opening: 1 }), /empties/);
  assert.equal(updateCustomer(deliver(make(), 1), { ...details, name: "New" }).entries.length, 1);
});

test("totals cover a day or a month and leave out cancelled entries", () => {
  let a = deliver(deliver(make({ name: "A" }), 2, 1), 3, 0, "2026-12-01");
  a = deliver(a, 9, 0, "2026-11-30");
  let b = deliver(make({ name: "B" }), 4);
  b = cancelDelivery(b, b.entries[0].id);
  const day = totals([a, b], T);
  assert.deepEqual([day.delivered, day.empties, day.rows.length], [2, 1, 1]);
  assert.equal(totals([a, b], "2026-12").delivered, 5);
});

test("search finds by name, area or number", () => {
  const list = [make({ name: "Ravi" }), make({ name: "Lakshmi", area: "Main Road", phone: "9000000001" })];
  const names = (q) => findCustomers(list, q).map((c) => c.name);
  assert.deepEqual(names("rav"), ["Ravi"]);
  assert.deepEqual(names("main"), ["Lakshmi"]);
  assert.deepEqual(names("90000 00"), ["Lakshmi"]);
  assert.deepEqual(names(""), ["Ravi", "Lakshmi"]);
});

test("message matches the agreed wording", () => {
  let c = deliver(make({ opening: 0 }), 39, 37, "2026-12-01");
  c = deliver(c, 2, 1);
  assert.equal(dayMessage(c, T), "VIVA Water: 2 cans delivered on 29/12. Empties returned: 1. "
    + "Cans with you: 3. Total this month: 41 cans.");
  assert.match(dayMessage(c, "2026-12-01"), /Cans with you: 2\. Total this month: 39 cans/);
  assert.equal(whatsappUrl("98765 43210", "a b"), "https://wa.me/919876543210?text=a%20b");
});

test("backup round-trips and damaged ones are refused", () => {
  const list = [addSkip(deliver(make(), 2, 1, "2026-12-28"), T)];
  const text = writeBackup(list, T);
  assert.deepEqual(readBackup(text), { customers: list, savedOn: T });
  assert.throws(() => readBackup("junk"), /not a backup/);
  assert.throws(() => readBackup('{"app":"credfin","version":1,"savedOn":"2026-12-29","loans":[]}'), /not a backup/);
  for (const edit of [(c) => { c.entries[0].empties = 99; }, (c) => { c.entries[0].delivered = "2"; },
    (c) => { c.skips = ["x"]; }, (c) => { c.paused = 1; }]) {
    const data = JSON.parse(text);
    edit(data.customers[0]);
    assert.throws(() => readBackup(JSON.stringify(data)), /damaged/);
  }
  assert.equal(needsBackup(list, "2026-12-22", T), true);
  assert.equal(needsBackup(list, "2026-12-23", T), false);
  assert.equal(needsBackup([], null, T), false);
});

test("Excel export is a zip with the customer in it", async () => {
  const bytes = Buffer.from(await excelReport([deliver(make({ name: "A & B" }), 2)]).arrayBuffer());
  assert.equal(bytes.subarray(0, 2).toString(), "PK");
  assert.ok(bytes.toString("utf8").includes("A &amp; B"));
});

test("every script is in the offline file list", () => {
  const worker = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  for (const file of readdirSync(new URL("../js", import.meta.url))) {
    assert.ok(worker.includes(`"${file.replace(".js", "")}"`), `${file} missing from sw.js`);
  }
});
