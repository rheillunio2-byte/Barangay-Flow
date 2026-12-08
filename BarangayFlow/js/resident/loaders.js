// Loads data into the shared state, then redraws the screens.

import { app, renderAll } from "./app.js";
import * as api from "../data.js";
import { toast } from "../shell.js";

async function load(label, task) {
  try { await task(); }
  catch (error) { toast(`${label}: ${error.message}`, "Could not load"); }
  renderAll();
}

export const loadRequests      = () => load("Requests", async () => { app.requests = await api.listMyRequests(); });
export const loadConcerns      = () => load("Concerns", async () => { app.concerns = await api.listMyConcerns(); });
export const loadAppointments  = () => load("Appointments", async () => { app.appointments = await api.listMyAppointments(); });
export const loadAnnouncements = () => load("Announcements", async () => { app.announcements = await api.listAnnouncements(); });
// Runs quietly in the background, so a dropped connection does not pop up a message every minute.
export const loadNotifications = async () => {
  try { app.notifications = await api.listNotifications(); } catch (e) { /* keep the old list */ }
  renderAll();
};
export const loadDocTypes      = () => load("Services", async () => { app.docTypes = await api.listDocumentTypes(); });
export const loadConfig        = () => load("Office hours", async () => { app.config = await api.getAppointmentConfig(); });

export function loadEverything() {
  return Promise.all([loadDocTypes(), loadRequests(), loadConcerns(), loadAppointments(),
                      loadAnnouncements(), loadNotifications(), loadConfig()]);
}
