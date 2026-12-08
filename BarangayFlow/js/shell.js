// The frame around every screen: navigation, toast messages and the pop-up window.

import { el, clear } from "./dom.js";

const crumb = document.getElementById("crumb");
const viewListeners = [];

// Other modules can ask to be told when a screen is opened (to refresh its data).
export function onViewShown(fn) { viewListeners.push(fn); }

export function showView(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === name));
  document.querySelectorAll(".nav-item").forEach(n => {
    const isActive = n.dataset.view === name;
    n.classList.toggle("active", isActive);
    if (isActive) n.setAttribute("aria-current", "page"); else n.removeAttribute("aria-current");
  });
  const active = document.querySelector(`.nav-item[data-view="${name}"]`);
  crumb.textContent = active ? active.querySelector("span").textContent : "Barangay portal";
  window.scrollTo({ top: 0 });
  viewListeners.forEach(fn => fn(name));
}

// One listener for every menu item and "go to" button, including ones added later.
document.addEventListener("click", (event) => {
  const nav = event.target.closest(".nav-item[data-view]");
  if (nav) { showView(nav.dataset.view); return; }
  const go = event.target.closest("[data-go]");
  if (go) showView(go.dataset.go);
});

// ---------- Toast ----------
let toastTimer;
export function toast(message, title = "Done") {
  const box = document.getElementById("toast");
  box.querySelector("b").textContent = title;
  document.getElementById("toastMessage").textContent = message;
  box.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), 6000);
}
document.getElementById("toastClose").addEventListener("click", () => document.getElementById("toast").classList.remove("show"));

// ---------- Modal ----------
const modal = document.getElementById("modal");
const modalBody = document.getElementById("modalBody");
const modalCard = modal.querySelector(".modal");
let lastFocused = null;

export function openModal(title, ...content) {
  lastFocused = document.activeElement;
  document.getElementById("modalTitle").textContent = title;
  clear(modalBody);
  content.flat().forEach(node => modalBody.append(node));
  modal.classList.add("show");
  document.getElementById("modalClose").focus();
}

export function closeModal() {
  modal.classList.remove("show");
  clear(modalBody);
  if (lastFocused && document.contains(lastFocused)) lastFocused.focus();
}

document.getElementById("modalClose").addEventListener("click", closeModal);
document.getElementById("modalDone").addEventListener("click", closeModal);
modal.addEventListener("click", e => { if (e.target === modal) closeModal(); });
document.addEventListener("keydown", e => {
  if (!modal.classList.contains("show")) return;
  if (e.key === "Escape") { closeModal(); return; }
  if (e.key === "Tab") {                       // keep keyboard focus inside the window
    const focusable = modalCard.querySelectorAll("button:not([disabled]), a[href], input:not([disabled]), select, textarea");
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

// Small label/value list used inside pop-ups.
export function detailList(rows) {
  return el("dl", { class: "detail-list" },
    rows.filter(r => r[1] !== null && r[1] !== undefined && r[1] !== "")
        .map(([label, value]) => el("div", {}, el("dt", { text: label }), el("dd", {}, value))));
}
