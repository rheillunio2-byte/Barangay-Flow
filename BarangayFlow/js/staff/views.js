// Which screens exist and which roles may open them.
// (Hiding a menu item is only a convenience; the database enforces access.)
const ALL = ["admin", "secretary", "treasurer", "official"];
const FRONT_DESK = ["admin", "secretary"];

export const VIEWS = [
  { id: "queue",           label: "Dashboard",         icon: "⌂", roles: ALL },
  { id: "s-requests",      label: "Requests",          icon: "▤", roles: FRONT_DESK },
  { id: "s-residents",     label: "Residents",         icon: "☺", roles: FRONT_DESK },
  { id: "s-verify",        label: "Verify accounts",   icon: "✔", roles: FRONT_DESK },
  { id: "s-concerns",      label: "Concerns",          icon: "⚑", roles: ["admin", "secretary", "official"] },
  { id: "s-appointments",  label: "Appointments",      icon: "▦", roles: FRONT_DESK },
  { id: "s-announcements", label: "Announcements",     icon: "✳", roles: ["admin", "secretary", "official"] },
  { id: "s-services",      label: "Document services", icon: "▧", roles: FRONT_DESK },
  { id: "s-payments",      label: "Payments",          icon: "₱", roles: ["admin", "treasurer"] },
  { id: "s-fees",          label: "Document fees",     icon: "◈", roles: ["treasurer"] },
  { id: "s-reports",       label: "Reports",           icon: "▥", roles: ALL },
  { id: "s-users",         label: "Accounts & roles",  icon: "⚙", roles: ["admin"] },
  { id: "s-settings",      label: "Office schedule",   icon: "◷", roles: ["admin"] },
  { id: "s-audit",         label: "Activity log",      icon: "☰", roles: ["admin"] }
];
