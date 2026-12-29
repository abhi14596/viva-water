/**
 * Creates an element. Text always goes in as text, never as HTML.
 * @param {string} tag
 * @param {Record<string, unknown>} [props] "on..." keys are event listeners
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat().filter((child) => child !== null && child !== undefined));
  return el;
}

/** Labelled input. */
export const field = (label, name, attrs = {}) =>
  h("label", { class: "field" }, h("span", {}, label), h("input", { name, autocomplete: "off", ...attrs }));

/** Reads a typed amount such as "20,000"; blank or invalid text becomes NaN. */
export function readNumber(form, name) {
  const text = form.elements[name].value.replace(/[,\s₹]/g, "");
  return /^\d+$/.test(text) ? Number(text) : NaN;
}

/**
 * Shows a dialog with a form. `onSubmit` may throw a AppError to keep it open.
 * @param {{title: string, body: Node[], action: string, danger?: boolean,
 *   onSubmit: (form: HTMLFormElement) => void, describeError: (error: unknown) => string}} options
 */
export function openDialog({ title, body, action, danger = false, onSubmit, describeError }) {
  const error = h("p", { class: "error", role: "alert" });
  const dialog = h("dialog", { "aria-label": title });
  const form = h("form", {
    novalidate: true,
    onsubmit: (event) => {
      event.preventDefault();
      try {
        onSubmit(form);
        dialog.close();
      } catch (problem) {
        error.textContent = describeError(problem);
      }
    },
  },
  h("h2", {}, title), ...body, error,
  h("div", { class: "actions" },
    h("button", { type: "button", class: "quiet", onclick: () => dialog.close() }, "Go back"),
    h("button", { class: danger ? "danger" : "primary" }, action)));
  dialog.append(form);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
