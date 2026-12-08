// Fills in the signed-in person's name, initials, greeting and today's date.
import { app, registerRenderer } from "./app.js";
import { manilaParts, formatDateLong } from "../schedule.js";

function render() {
  if (!app.profile) return;
  const fullName = app.profile.full_name || app.profile.email;
  const firstName = fullName.split(" ")[0];
  const initials = fullName.split(" ").filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join("") || "?";

  const { dateStr, minutes } = manilaParts();
  const hour = Math.floor(minutes / 60);
  document.getElementById("greetingWord").textContent = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  document.getElementById("welcomeName").textContent = firstName + ".";
  document.getElementById("welcomeDate").textContent = formatDateLong(dateStr).toUpperCase();
  document.getElementById("profileName").textContent = fullName;
  document.querySelectorAll(".avatar, .top-avatar").forEach(node => { node.textContent = initials; });
}
registerRenderer(render);
