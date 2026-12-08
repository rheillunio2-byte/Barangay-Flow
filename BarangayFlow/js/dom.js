// Small helpers for building page content safely.
// Text is always added with textContent / text nodes, never as HTML,
// so names or notes typed by users can never inject markup or scripts.

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  children.flat().forEach(child => {
    if (child === null || child === undefined || child === false) return;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  });
  return node;
}

export function clear(node) {
  node.replaceChildren();
}

export function emptyState(text) {
  return el("p", { class: "empty-state", text });
}

export function pill(label, cssClass) {
  return el("span", { class: "pill " + cssClass, text: label });
}

// Two-step confirmation for destructive actions (no browser pop-ups).
// Replaces `container`'s content with a question and Yes / No buttons.
export function askConfirm(container, { message, confirmText, cancelText = "Keep it", onConfirm, onCancel }) {
  const original = Array.from(container.childNodes);
  const restore = () => { container.replaceChildren(...original); if (onCancel) onCancel(); };
  const yes = el("button", { class: "btn btn-danger", type: "button", text: confirmText });
  const no = el("button", { class: "btn btn-light", type: "button", text: cancelText, onClick: restore });
  yes.addEventListener("click", async () => {
    yes.disabled = true; no.disabled = true;
    try { await onConfirm(); }
    catch (e) { yes.disabled = false; no.disabled = false; }   // onConfirm shows its own error message
  });
  container.replaceChildren(el("p", { class: "confirm-text", role: "alert", text: message }), el("div", { class: "inline-actions" }, yes, no));
  yes.focus();
}

// Disables a button and swaps its label while work is running.
export async function withBusy(button, busyText, work) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = busyText;
  try { return await work(); }
  finally { button.disabled = false; button.textContent = label; }
}

// Shows (or hides) the red message above a form's submit button.
export function setError(node, message) {
  node.textContent = message || "";
  node.hidden = !message;
}

export function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

// A labelled form field: field("Full name", input, "Optional hint")
export function field(label, control, hint, wide = false) {
  return el("label", { class: "field" + (wide ? " full" : "") }, label, control,
    hint ? el("small", { class: "field-hint", text: hint }) : null);
}

// A table that scrolls on small screens and stacks into cards on phones.
// columns: [{ label, cell: (row) => Node | string }]
export function dataTable(columns, rows, emptyText) {
  if (rows.length === 0) return emptyState(emptyText);
  const head = el("tr", {}, columns.map(c => el("th", { scope: "col", text: c.label })));
  const body = rows.map(row => el("tr", {}, columns.map(c =>
    el("td", { "data-label": c.label }, el("div", { class: "cell" }, c.cell(row))))));
  return el("div", { class: "table-scroll" },
    el("table", { class: "data-table" }, el("thead", {}, head), el("tbody", {}, body)));
}

// Tab buttons that filter a list. Returns the container; onChange(value) runs on click.
export function tabBar(options, selected, onChange) {
  const bar = el("div", { class: "tabs", role: "group" });
  const draw = (value) => {
    bar.replaceChildren(...options.map(([key, label]) => el("button", {
      class: "filter-tab" + (key === value ? " selected" : ""), type: "button", "aria-pressed": String(key === value),
      text: label, onClick: () => { draw(key); onChange(key); }
    })));
  };
  draw(selected);
  return bar;
}
