// Shared state for the resident pages. Each screen reads from here and
// registers a render function that runs whenever the data changes.

export const app = {
  profile: null,        // signed-in user's profile row
  resident: null,       // linked resident record (null until the barangay verifies and links it)
  docTypes: [],
  requests: [],
  concerns: [],
  appointments: [],
  announcements: [],
  notifications: [],
  config: null          // appointment settings, office hours, closures, services
};

const renderers = [];
export function registerRenderer(fn) { renderers.push(fn); }
export function renderAll() { renderers.forEach(fn => fn()); }
