// Demo mode helpers. Demo mode lets someone explore the whole app with FICTIONAL data kept only in
// this browser, when no real database is connected. It is opt-in (a button on the login page),
// always labelled (a badge on every page), and impossible on a configured site (see supabaseClient.js).
import { el } from "./dom.js";

const FLAG = "bf_demo";
const DATA = "bf_demo_db";
const SESSION = "sb-mock-auth";       // where the demo backend keeps the signed-in session

export function startDemo() {
  try { localStorage.setItem(FLAG, "1"); } catch (e) { /* storage blocked */ }
}

export function isDemoFlagSet() {
  try { return localStorage.getItem(FLAG) === "1"; } catch (e) { return false; }
}

// Forgets the demo and everything it created in this browser.
export function clearDemoData() {
  [localStorage, sessionStorage].forEach(store => {
    try { [FLAG, DATA, SESSION].forEach(k => store.removeItem(k)); } catch (e) { /* storage blocked */ }
  });
}

// Fresh demo data and signed out; the demo itself stays on.
export function resetDemo() {
  [localStorage, sessionStorage].forEach(store => {
    try { [DATA, SESSION].forEach(k => store.removeItem(k)); } catch (e) { /* storage blocked */ }
  });
  location.replace("login.html");
}

export function exitDemo() {
  clearDemoData();
  location.replace("login.html");
}

// A small badge on every page, so nobody mistakes the demo for the real system.
export function showDemoBadge() {
  if (document.getElementById("demoBadge")) return;
  document.body.classList.add("demo-on");       // leaves room below the page so the badge never hides content
  document.body.append(el("div", { id: "demoBadge", role: "region", "aria-label": "Demo mode" },
    el("b", { text: "DEMO" }),
    el("span", { class: "demo-badge-text", text: "Fictional data, kept only in this browser. No real e-mail, files or payments." }),
    el("button", { type: "button", text: "Reset", title: "Restore the original demo data and sign out", onClick: resetDemo }),
    el("button", { type: "button", text: "Exit demo", onClick: exitDemo })));
}
