// The resident app (index.html). Only signed-in, verified residents may use it.
import { requireRole, signOut } from "../auth.js";
import { app } from "../resident/app.js";
import * as api from "../data.js";
import { onViewShown, toast } from "../shell.js";
import "../resident/identity.js";
import "../resident/overview.js";
import "../resident/requests.js";
import "../resident/documents.js";
import "../resident/concerns.js";
import "../resident/appointments.js";
import "../resident/notifications.js";
import "../resident/profile.js";
import { loadEverything, loadRequests, loadConcerns, loadAppointments, loadNotifications } from "../resident/loaders.js";

const profile = await requireRole(["resident"]);

if (profile) {
  app.profile = profile;
  try {
    app.resident = await api.getMyResident(profile.id);       // null until the barangay links the account
  } catch (error) {
    toast(error.message, "Could not load your resident record");
  }

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    await signOut();
    location.replace("login.html");
  });

  document.body.classList.remove("guarding");
  loadEverything();

  // Keep statuses fresh when a screen is opened and once a minute for notifications.
  onViewShown(name => {
    if (name === "requests") loadRequests();
    if (name === "concerns") loadConcerns();
    if (name === "appointments") loadAppointments();
    loadNotifications();
  });
  setInterval(loadNotifications, 60 * 1000);
}
