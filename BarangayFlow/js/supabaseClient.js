// Creates the one Supabase client used by every page.
// Settings come from js/config.js (loaded as a normal script before this file).

import { isDemoFlagSet, clearDemoData, showDemoBadge } from "./demo.js";

const config = window.BARANGAYFLOW_CONFIG || {};
const realConfigured = Boolean(config.supabaseUrl && config.supabaseAnonKey);

// DEMO MODE: only possible when NO real database is configured. If the owner has filled in
// config.js, a leftover demo is wiped and never used, so the demo can never run on a real site.
let demoOn = false;
if (realConfigured) {
  if (isDemoFlagSet()) clearDemoData();
} else {
  demoOn = isDemoFlagSet();
}
export const isDemo = demoOn;
export const isRealConfigured = realConfigured;

// Loads the in-browser fake backend (BarangayFlow/demo) in place of Supabase, and creates the fictional data.
async function loadDemoBackend() {
  window.__BF_DEMO__ = true;
  window.__BF_DB_KEY__ = "bf_demo_db";
  window.__BF_YEAR__ = new Date(Date.now() + 8 * 3600e3).getUTCFullYear();
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("demo/demo-supabase.js", location.href).href;
    script.onload = resolve;
    script.onerror = () => reject(new Error("The demo could not be loaded."));
    document.head.append(script);
  });
  const { ensureDemoData } = await import("../demo/demo-seed.js");
  ensureDemoData();
}
if (isDemo) {
  try { await loadDemoBackend(); } catch (e) { /* the pages will say the library could not be loaded */ }
}

// Did the Supabase library (or the demo backend) load? Is there a database to talk to?
export const libraryLoaded = Boolean(window.supabase && window.supabase.createClient);
export const isConfigured = realConfigured || isDemo;
export const barangayName = isDemo ? "Barangay Demo (fictional)" : (config.barangayName || "Barangay");

// "Keep me signed in on this device" is remembered with a small flag.
//  - checked:   the login is stored in localStorage (survives closing the browser)
//  - unchecked: the login is stored in sessionStorage (ends when the tab closes)
const KEEP_KEY = "bf_keep_signed_in";

export function setKeepSignedIn(value) {
  try { localStorage.setItem(KEEP_KEY, value ? "1" : "0"); } catch (e) { /* storage blocked */ }
}
export function keepSignedIn() {
  try { return localStorage.getItem(KEEP_KEY) === "1"; } catch (e) { return false; }
}

// Tells Supabase where to keep the login, following the flag above.
const storageAdapter = {
  getItem(key) {
    return sessionStorage.getItem(key) ?? localStorage.getItem(key);
  },
  setItem(key, value) {
    const keep = keepSignedIn();
    (keep ? localStorage : sessionStorage).setItem(key, value);
    (keep ? sessionStorage : localStorage).removeItem(key);
  },
  removeItem(key) {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
};

export const supabase = (libraryLoaded && isConfigured)
  ? window.supabase.createClient(isDemo ? "https://demo.invalid" : config.supabaseUrl, isDemo ? "demo" : config.supabaseAnonKey, {
      auth: {
        storage: storageAdapter,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true   // needed for the password reset link
      }
    })
  : null;

if (isDemo) showDemoBadge();
