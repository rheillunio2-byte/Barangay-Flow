// Everything about signing in and protecting pages.
// Security note: hiding a page here is only a convenience. The real
// protection is Row Level Security in the database.

import { supabase } from "./supabaseClient.js";

// ---------- Roles ----------
export const ROLE_LABELS = {
  admin: "Administrator",
  secretary: "Barangay Secretary",
  treasurer: "Barangay Treasurer",
  official: "Barangay Official",
  resident: "Resident"
};

// Where each role lands after signing in.
const ROLE_HOME = {
  resident: "index.html",
  admin: "staff.html",
  secretary: "staff.html",
  treasurer: "staff.html",
  official: "staff.html"
};

export function homeFor(role) {
  return ROLE_HOME[role] || "login.html";
}

// ---------- Friendly error messages ----------
// Wrong password and unknown email give the SAME message on purpose,
// so nobody can use the form to find out who has an account.
export function friendlyError(error) {
  const text = String((error && error.message) || "");
  const code = String((error && error.code) || "");
  if (code === "invalid_credentials" || /invalid login credentials/i.test(text)) {
    return "Incorrect email or password.";
  }
  if (code === "email_not_confirmed" || /email not confirmed/i.test(text)) {
    return "Please confirm your email first. Check your inbox for the confirmation link.";
  }
  if (code === "over_request_rate_limit" || code === "over_email_send_rate_limit" || (error && error.status === 429)) {
    return "Too many attempts. Please wait a few minutes and try again.";
  }
  if (code === "user_banned") {
    return "This account is not allowed to sign in. Please contact the barangay office.";
  }
  if (code === "weak_password" || /password should/i.test(text)) {
    return "That password is too weak. Use at least 8 characters with letters and numbers.";
  }
  if (code === "same_password" || /different from the old password/i.test(text)) {
    return "Choose a password you have not used before.";
  }
  if (/failed to fetch|network|load failed/i.test(text) || (error && error.name === "AuthRetryableFetchError")) {
    return "Cannot reach the server. Check your internet connection and try again.";
  }
  return "Something went wrong. Please try again.";
}

// ---------- Sign in / out ----------
export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(friendlyError(error));
  return data;
}

export async function signUp(fullName, email, password) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { full_name: fullName },                          // the database ignores any "role" sent here
      emailRedirectTo: new URL("login.html", location.href).href
    }
  });
  if (error) throw new Error(friendlyError(error));
  return data;
}

// True once this page itself has started signing out, so the "signed out in
// another tab" listener below does not also redirect and overwrite our message.
let leavingPage = false;

export async function signOut() {
  leavingPage = true;
  try {
    await supabase.auth.signOut({ scope: "local" });  // ends this device's session
  } catch (e) { /* even if the network fails, the local copy is cleared below */ }
}

// Always the same answer, whether or not the email has an account.
export async function requestPasswordReset(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: new URL("reset-password.html", location.href).href
  });
  if (error && (error.status === 429 || /fetch|network/i.test(error.message || ""))) {
    throw new Error(friendlyError(error));
  }
}

export async function updatePassword(newPassword) {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw new Error(friendlyError(error));
}

// ---------- Who is signed in? ----------
// Asks the server (not just the browser's saved copy) so a deleted or
// disabled account is noticed.
// Returns { user, profile }. user is null when signed out; profile is null
// when the profile row is missing.
export async function getAccount() {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data || !data.user) return { user: null, profile: null };
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, email, full_name, phone, role, status")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  return { user: data.user, profile };
}

export async function getCurrentProfile() {
  return (await getAccount()).profile;
}

// ---------- Protecting a page ----------
const IDLE_LIMIT_MS = 30 * 60 * 1000;   // sign out after 30 minutes without activity

function startIdleTimer() {
  let timer;
  const restart = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      await signOut();
      location.replace("login.html?reason=idle");
    }, IDLE_LIMIT_MS);
  };
  ["click", "keydown", "touchstart", "scroll"].forEach(name =>
    document.addEventListener(name, restart, { passive: true }));
  restart();
}

export function showFatalError(message) {
  document.body.classList.remove("guarding");
  document.body.replaceChildren();
  const box = document.createElement("div");
  box.className = "fatal-error";
  box.setAttribute("role", "alert");
  const text = document.createElement("p");
  text.textContent = message;
  const link = document.createElement("a");
  link.href = "login.html";
  link.textContent = "Back to sign in";
  box.append(text, link);
  document.body.append(box);
}

// Call this at the top of a protected page.
//   const profile = await requireRole(["resident"]);
// Sends visitors who are signed out, unverified or in the wrong role
// somewhere else, and only returns when the visitor may stay.
export async function requireRole(allowedRoles) {
  if (!supabase) {
    location.replace("login.html");
    return null;
  }

  let account;
  try {
    account = await getAccount();
  } catch (e) {
    showFatalError("We could not load your account. Please check your connection or contact the barangay office.");
    return null;
  }

  if (!account.user) {
    location.replace("login.html");
    return null;
  }
  const profile = account.profile;
  if (!profile) {
    await signOut();
    showFatalError("Your account profile was not found. Please contact the barangay office.");
    return null;
  }
  if (profile.status !== "active") {
    location.replace("account-status.html");
    return null;
  }
  if (!allowedRoles.includes(profile.role)) {
    location.replace(homeFor(profile.role));   // e.g. a resident opening the staff page
    return null;
  }

  // Signed out in another tab? Leave this page too.
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && !leavingPage) location.replace("login.html");
  });
  startIdleTimer();
  return profile;
}
