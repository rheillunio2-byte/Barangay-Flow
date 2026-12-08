// The bell: shows in-app notifications created by the database when something changes.
import { app, registerRenderer } from "./app.js";
import { el, emptyState } from "../dom.js";
import * as api from "../data.js";
import { formatDateTime } from "../schedule.js";
import { openModal, closeModal, showView } from "../shell.js";
import { loadNotifications } from "./loaders.js";

function render() {
  const unread = app.notifications.filter(n => !n.is_read).length;
  document.getElementById("notificationDot").hidden = unread === 0;
  document.getElementById("notificationBtn").setAttribute("aria-label",
    unread ? `Notifications, ${unread} unread` : "Notifications");
}

document.getElementById("notificationBtn").addEventListener("click", async () => {
  const items = app.notifications;
  const content = items.length === 0
    ? [emptyState("You're all caught up. Updates about your requests, concerns and appointments will appear here.")]
    : items.map(n => el("button", {
        class: "notif-item" + (n.is_read ? "" : " unread"), type: "button",
        onClick: () => { closeModal(); if (n.link_view) showView(n.link_view); }
      },
      el("b", { text: n.title }),
      n.body ? el("span", { text: n.body }) : null,
      el("small", { text: formatDateTime(n.created_at) })));
  openModal("Notifications", content);

  if (items.some(n => !n.is_read)) {
    try { await api.markAllNotificationsRead(); await loadNotifications(); } catch (e) { /* the list still shows */ }
  }
});

registerRenderer(render);
