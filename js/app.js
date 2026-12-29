import { needsBackup, readBackup, writeBackup } from "./backup.js";
import { longDate, shortDate, today } from "./dates.js";
import { field, h, openDialog, readNumber } from "./dom.js";
import { dayMessage, whatsappUrl } from "./message.js";
import { excelReport } from "./report.js";
import { loadState, rawState, saveState, STORE_KEY } from "./store.js";
import {
  addDelivery, addSkip, AppError, cancelDelivery, cans, cansWith, createCustomer, dayStatus,
  findCustomers, ledger, phoneDigits, removeSkip, totals, updateCustomer,
} from "./water.js";

const main = document.querySelector("main");
const toast = document.querySelector("#toast");
const numeric = { inputmode: "numeric" };
let state;
let shownDate = today();
let toastTimer;
let query = "";
let report = { by: "day", date: today() };

// ---------- helpers ----------

function describeError(error) {
  if (error instanceof AppError) return error.message;
  console.error(error);
  if (error?.name === "QuotaExceededError") return "Not saved: this phone's storage is full.";
  return "Something went wrong and nothing was saved. Please try again.";
}

function notify(text) {
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 4000);
}

function attempt(action) {
  try {
    action();
  } catch (error) {
    notify(describeError(error));
  }
}

/** Saves first, so the screen never shows something that was not stored. */
function commit(next) {
  saveState(next);
  state = next;
  render();
}

const replaceCustomer = (customer) =>
  commit({ ...state, customers: state.customers.map((c) => (c.id === customer.id ? customer : c)) });

const findCustomer = (id) => state.customers.find((c) => c.id === id);
const byRoute = (a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const returned = (n) => `${n} ${n === 1 ? "empty" : "empties"} returned`;

function record(customer, delivery) {
  replaceCustomer(addDelivery(customer, delivery, today()));
  notify(`Saved for ${customer.name}: ${cans(delivery.delivered)} delivered, ${returned(delivery.empties)}`);
}

const sendMessage = (customer, date) =>
  window.open(whatsappUrl(customer.phone, dayMessage(customer, date)), "_blank", "noopener");

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const header = (title, back) => h("header", {},
  back ? h("a", { class: "back", href: back, "aria-label": "Back" }, "‹") : null, h("h1", {}, title));

const phoneLink = (customer) => h("a", {
  class: "phone", href: `tel:+${phoneDigits(customer.phone)}`, "aria-label": `Call ${customer.name}, ${customer.phone}`,
}, customer.phone);

/** Search box whose results refresh without the box losing the keyboard. */
function searchable(customers, renderList) {
  const results = h("div", { class: "results" });
  const refresh = () => {
    const found = findCustomers(customers, query);
    results.replaceChildren(...(found.length ? renderList(found)
      : [h("p", { class: "hint" }, query ? "No customer matches that." : "No customers here.")]));
  };
  refresh();
  return [h("input", {
    type: "search", value: query, placeholder: "Search name, number or area", "aria-label": "Search customers",
    oninput: (event) => { query = event.target.value; refresh(); },
  }), results];
}

// ---------- dialogs ----------

function deliveryDialog(customer) {
  const visited = dayStatus(customer, today()).kind === "visited";
  openDialog({
    title: customer.name,
    body: [
      visited ? h("p", {}, "Cans are already recorded today. This adds to them.") : null,
      field("Cans delivered", "delivered", { ...numeric, value: visited ? 0 : customer.usual }),
      field(`Empties returned (has ${cans(cansWith(customer))})`, "empties", { ...numeric, value: 0 }),
      field("Date", "date", { type: "date", value: today(), max: today() }),
    ].filter(Boolean),
    action: "Save delivery",
    describeError,
    onSubmit: (form) => record(customer, {
      delivered: readNumber(form, "delivered"), empties: readNumber(form, "empties"), date: form.elements.date.value,
    }),
  });
}

function cancelDialog(customer, entry) {
  openDialog({
    title: "Cancel this delivery?",
    body: [h("p", {}, `${cans(entry.delivered)} delivered and ${entry.empties} returned on ${longDate(entry.date)} `
      + "will no longer count. It stays on the card, crossed out.")],
    action: "Cancel delivery",
    danger: true,
    describeError,
    onSubmit: () => replaceCustomer(cancelDelivery(findCustomer(customer.id), entry.id)),
  });
}

function deleteDialog(customer) {
  openDialog({
    title: `Delete ${customer.name}?`,
    body: [h("p", {}, "They have no deliveries. This can't be undone.")],
    action: "Delete customer",
    danger: true,
    describeError,
    onSubmit: () => {
      saveState({ ...state, customers: state.customers.filter((c) => c.id !== customer.id) });
      state = loadState();
      location.replace("#customers");
    },
  });
}

// ---------- screens ----------

const emptyState = () => h("section", { class: "empty" },
  h("p", {}, "No customers yet. Add the homes you deliver to."),
  h("a", { class: "button primary", href: "#new" }, "New customer"));

function todayRow(customer) {
  const date = today();
  const status = dayStatus(customer, date);
  const other = (label) => h("button", {
    class: "quiet", "aria-label": `${label} for ${customer.name}`, onclick: () => deliveryDialog(customer),
  }, label);
  // Every state has the same shape, so rows don't move and a double tap can't
  // land on the next customer's button.
  const views = {
    waiting: () => [
      h("button", {
        class: "primary", "aria-label": `Record ${cans(customer.usual)} for ${customer.name}`,
        onclick: () => attempt(() => record(customer, { date: today(), delivered: customer.usual, empties: 0 })),
      }, cans(customer.usual)),
      other("Other"),
      h("button", {
        class: "quiet", "aria-label": `No need today for ${customer.name}`,
        onclick: () => attempt(() => replaceCustomer(addSkip(customer, today()))),
      }, "No need today"),
    ],
    visited: () => [
      h("span", { class: "tick" }, `✓ ${cans(status.delivered)}`),
      other("Add more"),
      h("button", { class: "quiet", onclick: () => sendMessage(customer, date) }, "WhatsApp"),
    ],
    skipped: () => [
      h("span", { class: "tick skipped" }, "No need"),
      other("Other"),
      h("button", { class: "quiet", onclick: () => attempt(() => replaceCustomer(removeSkip(customer, date))) }, "Undo"),
    ],
  };
  const [firstCell, ...buttons] = views[status.kind]();
  const empties = status.kind === "visited" && status.empties ? `, ${returned(status.empties)} today` : "";
  return h("li", { class: "stop" },
    h("div", { class: "who" },
      h("a", { class: "name", href: `#customer/${customer.id}` }, customer.name),
      phoneLink(customer),
      h("span", {}, `Has ${cans(cansWith(customer))}${empties}`)),
    firstCell, h("div", { class: "actions" }, buttons));
}

/** Rows under a heading for each area, in route order. */
function groupedByArea(customers, row) {
  const groups = new Map();
  for (const c of [...customers].sort(byRoute)) groups.set(c.area, [...(groups.get(c.area) ?? []), c]);
  return [...groups].flatMap(([area, members]) => [
    groups.size > 1 || area ? h("h2", {}, area || "No area") : null,
    h("ul", { class: "list" }, members.map(row)),
  ]).filter(Boolean);
}

function todayScreen() {
  const date = today();
  const day = totals(state.customers, date);
  // A paused customer still shows on a day they were visited, so the list adds up.
  const route = state.customers.filter((c) => !c.paused || dayStatus(c, date).kind === "visited");
  const waiting = route.filter((c) => dayStatus(c, date).kind === "waiting").length;
  return [
    header(`Today, ${shortDate(date)}`),
    needsBackup(state.customers, state.lastBackup, date)
      ? h("a", { class: "notice", href: "#backup" },
        state.lastBackup ? `Last backup was ${longDate(state.lastBackup)}. Save a new one.`
          : "No backup yet. If this phone is lost, so are your records. Save one now.")
      : null,
    ...(state.customers.length === 0 ? [emptyState()] : [
      h("section", { class: "total" }, h("span", {}, "Delivered today"),
        h("strong", {}, cans(day.delivered)),
        h("span", {}, `${returned(day.empties)}. ${waiting ? `${plural(waiting, "customer")} left` : "Round finished"}`)),
      ...searchable(route, (found) => groupedByArea(found, todayRow)),
    ]),
  ];
}

function customersScreen() {
  const row = (c) => h("li", {}, h("a", { class: "line", href: `#customer/${c.id}` },
    h("strong", {}, c.name), h("strong", {}, cans(cansWith(c))),
    h("span", {}, c.phone), h("span", {}, c.paused ? "paused" : `usually ${c.usual}`)));
  if (state.customers.length === 0) return [header("Customers"), emptyState()];
  return [
    header("Customers"),
    h("section", { class: "total" }, h("span", {}, "Cans out with customers"),
      h("strong", {}, cans(state.customers.reduce((sum, c) => sum + cansWith(c), 0))),
      h("span", {}, plural(state.customers.length, "customer"))),
    h("a", { class: "button primary", href: "#new" }, "New customer"),
    ...searchable(state.customers, (found) => {
      const paused = found.filter((c) => c.paused).sort(byRoute);
      return [
        ...groupedByArea(found.filter((c) => !c.paused), row),
        ...(paused.length ? [h("h2", {}, "Paused"), h("ul", { class: "list" }, paused.map(row))] : []),
      ];
    }),
  ];
}

function customerForm(customer) {
  const error = h("p", { class: "error", role: "alert" });
  const areas = [...new Set(state.customers.map((c) => c.area).filter(Boolean))].sort();
  const form = h("form", {
    novalidate: true,
    onsubmit: (event) => {
      event.preventDefault();
      try {
        const value = (name) => form.elements[name].value;
        const details = {
          name: value("name"), phone: value("phone"), area: value("area"),
          usual: readNumber(form, "usual"), opening: readNumber(form, "opening"),
        };
        const saved = customer ? updateCustomer(customer, details) : createCustomer(details);
        saveState({
          ...state,
          customers: customer ? state.customers.map((c) => (c.id === saved.id ? saved : c)) : [...state.customers, saved],
        });
        state = loadState();
        location.replace(`#customer/${saved.id}`);
      } catch (problem) {
        error.textContent = describeError(problem);
      }
    },
  },
  field("Customer's name", "name", { value: customer?.name ?? "" }),
  field("Contact number", "phone", { type: "tel", value: customer?.phone ?? "" }),
  field("Area, street or block (optional)", "area", { value: customer?.area ?? "", list: "areas" }),
  h("datalist", { id: "areas" }, areas.map((area) => h("option", { value: area }))),
  h("div", { class: "pair" },
    field("Usual cans per delivery", "usual", { ...numeric, value: customer?.usual ?? 1 }),
    field("Cans they had at the start", "opening", { ...numeric, value: customer?.opening ?? 0 })),
  h("p", { class: "hint" }, "Cans at the start means your cans already in their home before the first delivery recorded here."),
  error,
  h("button", { class: "primary" }, customer ? "Save changes" : "Save customer"));
  return [header(customer ? "Edit customer" : "New customer", customer ? `#customer/${customer.id}` : "#customers"), form];
}

function customerScreen(customer) {
  const month = totals([customer], today().slice(0, 7));
  const rows = [
    ...ledger(customer),
    ...customer.entries.filter((e) => e.cancelled).map((entry) => ({ entry })),
  ].sort((a, b) => b.entry.date.localeCompare(a.entry.date));
  const cardRow = ({ entry, withCustomer }) => {
    const label = `delivery of ${longDate(entry.date)}`;
    if (entry.cancelled) {
      return h("tr", { class: "cancelled" }, h("td", {}, shortDate(entry.date)),
        h("td", { class: "num" }, h("s", {}, String(entry.delivered))), h("td", { class: "num" }, h("s", {}, String(entry.empties))),
        h("td", { colspan: 2 }, "Cancelled"));
    }
    return h("tr", {}, h("td", {}, shortDate(entry.date)),
      h("td", { class: "num" }, String(entry.delivered)), h("td", { class: "num" }, String(entry.empties)),
      h("td", { class: "num" }, String(withCustomer)),
      h("td", { class: "tools" },
        h("button", { "aria-label": `Send ${label} on WhatsApp`, onclick: () => sendMessage(customer, entry.date) }, "Send"),
        h("button", { "aria-label": `Cancel ${label}`, onclick: () => cancelDialog(customer, entry) }, "✕")));
  };
  return [
    header(customer.name, "#customers"),
    h("div", { class: "contact" }, phoneLink(customer), customer.area ? h("span", {}, customer.area) : null),
    customer.paused ? h("p", { class: "notice" }, "Paused. Not on the daily round.") : null,
    h("section", { class: "total" }, h("span", {}, "Cans with customer"), h("strong", {}, cans(cansWith(customer))),
      h("span", {}, `This month: ${month.delivered} delivered, ${month.empties} returned`)),
    h("button", { class: "primary", onclick: () => deliveryDialog(customer) }, "Add delivery"),
    rows.length ? h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Date"), h("th", { class: "num" }, "Given"),
        h("th", { class: "num" }, "Empty"), h("th", { class: "num" }, "Has"), h("th", { "aria-label": "Actions" }))),
      h("tbody", {}, rows.map(cardRow))))
      : h("p", { class: "hint" }, "No deliveries yet."),
    h("div", { class: "actions" },
      h("a", { class: "button quiet", href: `#edit/${customer.id}` }, "Edit"),
      h("button", { class: "quiet", onclick: () => attempt(() => replaceCustomer({ ...customer, paused: !customer.paused })) },
        customer.paused ? "Start again" : "Pause"),
      customer.entries.length === 0
        ? h("button", { class: "quiet late", onclick: () => deleteDialog(customer) }, "Delete") : null),
  ];
}

function reportsScreen() {
  const period = report.by === "day" ? report.date : report.date.slice(0, 7);
  const result = totals(state.customers, period);
  const [year, month] = report.date.split("-");
  const show = (change) => { report = { ...report, ...change }; render(); };
  const choice = (by, label) => h("button", {
    class: report.by === by ? "primary" : "quiet", "aria-pressed": String(report.by === by), onclick: () => show({ by }),
  }, label);
  return [
    header("Reports"),
    h("div", { class: "actions" }, choice("day", "Day"), choice("month", "Month")),
    h("label", { class: "field" }, h("span", {}, report.by === "day" ? "Date" : "Any date in the month"),
      h("input", {
        type: "date", value: report.date, max: today(),
        onchange: (event) => { if (event.target.value) show({ date: event.target.value }); },
      })),
    h("section", { class: "total" },
      h("span", {}, `Delivered ${report.by === "day" ? `on ${longDate(report.date)}` : `in ${Number(month)}/${year}`}`),
      h("strong", {}, cans(result.delivered)),
      h("span", {}, `${returned(result.empties)}, ${plural(result.rows.length, "customer")}`)),
    result.rows.length ? h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Customer"), h("th", { class: "num" }, "Given"), h("th", { class: "num" }, "Empty"))),
      h("tbody", {}, [...result.rows].sort((a, b) => byRoute(a.customer, b.customer)).map((r) => h("tr", {},
        h("td", {}, h("a", { class: "name", href: `#customer/${r.customer.id}` }, r.customer.name), phoneLink(r.customer)),
        h("td", { class: "num" }, String(r.delivered)), h("td", { class: "num" }, String(r.empties)))))))
      : h("p", { class: "hint" }, "Nothing was delivered then."),
    h("button", {
      class: "quiet", disabled: state.customers.length === 0,
      onclick: () => attempt(() => download(excelReport(state.customers), `viva-water-${today()}.xlsx`)),
    }, "Export everything to Excel"),
  ];
}

function backupFile() {
  // A .txt name because phones refuse to share .json files.
  return new File([writeBackup(state.customers, today())], `viva-water-backup-${today()}.txt`, { type: "text/plain" });
}

async function shareBackup() {
  try {
    await navigator.share({ files: [backupFile()] });
  } catch (error) {
    if (error.name === "AbortError") return; // the user closed the share menu
    console.error(error);
    notify("Sharing didn't work. Use 'Save to this phone' instead.");
    return;
  }
  attempt(() => {
    commit({ ...state, lastBackup: today() });
    notify("Backup shared");
  });
}

async function chooseRestore(input) {
  const [file] = input.files;
  if (!file) return;
  try {
    const backup = readBackup(await file.text());
    openDialog({
      title: "Replace everything with this backup?",
      body: [h("p", {}, `The backup is from ${longDate(backup.savedOn)} and has ${plural(backup.customers.length, "customer")}. `
        + `It replaces the ${plural(state.customers.length, "customer")} on this phone now.`)],
      action: "Replace",
      danger: true,
      describeError,
      onSubmit: () => {
        commit({ customers: backup.customers, lastBackup: backup.savedOn });
        notify("Backup restored");
      },
    });
  } catch (error) {
    notify(describeError(error));
  } finally {
    input.value = "";
  }
}

function backupScreen() {
  const empty = state.customers.length === 0;
  const canShare = Boolean(navigator.canShare?.({ files: [backupFile()] }));
  const save = () => attempt(() => {
    const file = backupFile();
    download(file, file.name);
    commit({ ...state, lastBackup: today() });
  });
  const picker = h("input", { type: "file", hidden: true, onchange: () => chooseRestore(picker) });
  return [
    header("Backup"),
    h("p", {}, "Your records are only on this phone. Keep a copy somewhere else, such as Google Drive or "
      + "a WhatsApp message to yourself. The file has customers' names and numbers, so keep it private."),
    h("p", { class: "hint" }, state.lastBackup ? `Last backup: ${longDate(state.lastBackup)}` : "No backup yet"),
    h("div", { class: "stack" },
      canShare ? h("button", { class: "primary", disabled: empty, onclick: shareBackup }, "Send backup to Drive or WhatsApp") : null,
      h("button", { class: canShare ? "quiet" : "primary", disabled: empty, onclick: save }, "Save to this phone"),
      h("button", { class: "quiet", onclick: () => picker.click() }, "Restore from a backup"), picker),
  ];
}

/** Shown when saved data can't be read. Nothing is overwritten. */
const brokenScreen = () => [
  header("Your records can't be read"),
  h("p", {}, "The saved data looks damaged. Nothing has been deleted. Save a copy of it before doing anything else."),
  h("button", { class: "primary", onclick: () => download(new Blob([rawState()]), "viva-water-damaged.txt") }, "Save a copy"),
];

// ---------- start ----------

function currentScreen() {
  const [route, id] = location.hash.slice(1).split("/");
  const customer = id ? findCustomer(id) : undefined;
  switch (route) {
    case "customers": return customersScreen();
    case "new": return customerForm();
    case "customer": return customer ? customerScreen(customer) : customersScreen();
    case "edit": return customer ? customerForm(customer) : customersScreen();
    case "reports": return reportsScreen();
    case "backup": return backupScreen();
    default: return todayScreen();
  }
}

function render() {
  shownDate = today();
  main.replaceChildren(...(state ? currentScreen() : brokenScreen()).filter(Boolean));
  const route = location.hash.slice(1).split("/")[0] || "today";
  const tab = ["new", "customer", "edit"].includes(route) ? "customers" : route;
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === `#${tab}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

function reload() {
  try {
    state = loadState();
  } catch (error) {
    console.error(error);
    state = undefined;
  }
  render();
}

window.addEventListener("hashchange", () => {
  document.querySelector("dialog")?.close();
  query = "";
  render();
  scrollTo(0, 0);
});
// Another tab saved something: pick it up so this one can't overwrite it.
window.addEventListener("storage", (event) => {
  if (event.key !== STORE_KEY && event.key !== null) return;
  document.querySelector("dialog")?.close();
  reload();
});
// Reopened on a new day: refresh, unless a form is being filled in.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && shownDate !== today() && !document.querySelector("form")) {
    report = { by: "day", date: today() };
    render();
  }
});

reload();
// Ask the browser not to clear the records when the phone runs low on space.
navigator.storage?.persist?.().catch(console.error);
navigator.serviceWorker?.register("sw.js").catch(console.error);
