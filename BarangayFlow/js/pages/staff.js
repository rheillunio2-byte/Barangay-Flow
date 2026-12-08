// The staff workspace (staff.html). Only signed-in staff may stay.
// The menu is built from the person's role; the database enforces access either way.
import { requireRole, signOut, ROLE_LABELS } from "../auth.js";
import { el } from "../dom.js";
import { showView, toast } from "../shell.js";
import { staff } from "../staff/app.js";
import { VIEWS } from "../staff/views.js";
import "../staff/dashboard.js";
import "../staff/requests.js";
import "../staff/residents.js";
import "../staff/verification.js";
import "../staff/concerns.js";
import "../staff/appointments.js";
import "../staff/announcements.js";
import "../staff/services.js";
import "../staff/users.js";
import "../staff/settings.js";
import "../staff/payments.js";
import "../staff/fees.js";
import "../staff/audit.js";
import "../staff/reportsScreen.js";

const profile = await requireRole(["admin", "secretary", "treasurer", "official"]);

if (profile) {
  staff.profile = profile;
  const name = profile.full_name || profile.email;
  const initials = name.split(" ").filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join("") || "?";
  document.getElementById("profileName").textContent = name;
  document.getElementById("profileRole").textContent = ROLE_LABELS[profile.role];
  document.querySelectorAll(".avatar, .top-avatar").forEach(n => { n.textContent = initials; });

  const nav = document.getElementById("staffNav");
  VIEWS.filter(v => v.roles.includes(profile.role)).forEach((v, i) => {
    nav.append(el("button", { class: "nav-item", type: "button", "data-view": v.id },
      el("i", { "aria-hidden": "true", text: v.icon }), el("span", { text: v.label }), el("kbd", { text: String(i + 1).padStart(2, "0") })));
  });

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    await signOut();
    location.replace("login.html");
  });

  document.body.classList.remove("guarding");
  showView("queue");
}
