// Small helpers shared by the sign-in pages.

import { libraryLoaded, isConfigured } from "./supabaseClient.js";

export function showAlert(box, message, kind = "error") {
  box.textContent = message;
  box.className = "auth-alert auth-alert-" + kind;
  box.setAttribute("role", kind === "error" ? "alert" : "status");
  box.hidden = false;
}

export function hideAlert(box) {
  box.hidden = true;
  box.textContent = "";
}

export function setBusy(button, busy, busyText) {
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = busyText;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  } else {
    button.textContent = button.dataset.label || button.textContent;
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

// Shows or clears the red message under one input.
export function setFieldError(input, message) {
  const note = document.getElementById(input.id + "-error");
  input.setAttribute("aria-invalid", message ? "true" : "false");
  if (note) note.textContent = message || "";
}

// "Show / Hide" button next to password boxes.
export function initPasswordToggles() {
  document.querySelectorAll("[data-toggle-password]").forEach(button => {
    const input = document.getElementById(button.dataset.togglePassword);
    button.addEventListener("click", () => {
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      button.textContent = showing ? "Show" : "Hide";
      button.setAttribute("aria-pressed", String(!showing));
      button.setAttribute("aria-label", (showing ? "Show" : "Hide") + " password");
    });
  });
}

// Checks that the library loaded and config.js is filled in.
// If not, explains it on the page and turns the form off. Returns true when ready.
export function checkSetup(alertBox, form, { onSignIn = false } = {}) {
  let problem = "", kind = "error";
  if (!isConfigured) {
    kind = "info";                                        // not an error: the site simply has no database yet
    problem = onSignIn
      ? "Barangay-Flow is not connected to a database yet, so signing in is switched off. Try the demo below, or connect Supabase (see docs/SETUP.md)."
      : "Barangay-Flow is not connected to a database yet. Go to the sign-in page to try the demo, or connect Supabase (see docs/SETUP.md).";
  } else if (!libraryLoaded) {
    problem = "The sign-in library could not be loaded. Check your internet connection and reload the page.";
  }
  if (problem) {
    showAlert(alertBox, problem, kind);
    if (form) form.querySelectorAll("input, button").forEach(el => { el.disabled = true; });
    return false;
  }
  return true;
}
