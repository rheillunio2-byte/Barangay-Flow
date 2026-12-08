// Helpers shared by the staff screens.
import { el, setError, withBusy } from "../dom.js";
import { openModal, closeModal } from "../shell.js";

export function fullName(r) {
  if (!r) return "";
  return [r.first_name, r.middle_name, r.last_name, r.suffix].filter(Boolean).join(" ");
}
export function listName(r) {
  const given = [r.first_name, r.middle_name].filter(Boolean).join(" ");
  return `${r.last_name}${r.suffix ? " " + r.suffix : ""}, ${given}`;
}

// Opens a small pop-up asking for a message. Resolves with the text, or null if closed.
export function askRemark({ title, label, required = false, confirmText = "Confirm", hint = "" }) {
  return new Promise(resolve => {
    const box = el("textarea", { rows: "4", maxlength: "500", "aria-label": label });
    const error = el("p", { class: "form-error", role: "alert", hidden: true });
    const ok = el("button", { class: "btn btn-dark", type: "button", text: confirmText });
    ok.addEventListener("click", () => {
      const text = box.value.trim();
      if (required && !text) return setError(error, "A message is required.");
      closeModal(); resolve(text);
    });
    openModal(title,
      el("label", { class: "field" }, label, box, hint ? el("small", { class: "field-hint", text: hint }) : null),
      error, el("div", { class: "inline-actions" }, ok));
    box.focus();
    // closing the pop-up any other way cancels
    const watcher = new MutationObserver(() => {
      if (!document.getElementById("modal").classList.contains("show")) { watcher.disconnect(); resolve(null); }
    });
    watcher.observe(document.getElementById("modal"), { attributes: true, attributeFilter: ["class"] });
  });
}

// Runs a save, shows errors in `errorBox`, and returns true on success.
export async function submitWith(button, busyText, errorBox, work) {
  setError(errorBox, "");
  let done = false;
  await withBusy(button, busyText, async () => {
    try { await work(); done = true; } catch (e) { setError(errorBox, e.message); }
  });
  return done;
}
