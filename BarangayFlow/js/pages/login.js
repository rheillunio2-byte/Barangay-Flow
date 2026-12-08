// Sign-in page.
import { setKeepSignedIn, keepSignedIn, isDemo, isRealConfigured } from "../supabaseClient.js";
import { startDemo } from "../demo.js";
import { el } from "../dom.js";
import { signIn, signOut, getAccount, homeFor } from "../auth.js";
import { validateEmail } from "../validators.js";
import { showAlert, hideAlert, setBusy, setFieldError, initPasswordToggles, checkSetup } from "../ui.js";

const form = document.getElementById("loginForm");
const alertBox = document.getElementById("alert");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const keepBox = document.getElementById("keep");
const submitBtn = document.getElementById("submitBtn");

initPasswordToggles();

// Messages carried in the address, e.g. login.html?reason=idle
const params = new URLSearchParams(location.search);
if (params.get("reason") === "idle") {
  showAlert(alertBox, "You were signed out after 30 minutes of inactivity. Please sign in again.", "info");
} else if (params.get("reset") === "1") {
  showAlert(alertBox, "Your password was changed. Please sign in with the new password.", "success");
}

// Nothing connected: offer the demo. Demo on: offer one-click sign-in for each fictional account.
if (!isRealConfigured && !isDemo) {
  document.getElementById("demoPanel").hidden = false;
  document.getElementById("demoStart").addEventListener("click", () => { startDemo(); location.reload(); });
}
if (isDemo) showDemoAccounts();

async function showDemoAccounts() {
  const { DEMO_ACCOUNTS, DEMO_PASSWORD } = await import("../../demo/demo-seed.js");
  document.getElementById("demoPassword").textContent = DEMO_PASSWORD;
  const list = document.getElementById("demoAccountList");
  DEMO_ACCOUNTS.forEach(account => list.append(el("button", { class: "demo-account", type: "button", onClick: () => {
    emailInput.value = account.email; passwordInput.value = DEMO_PASSWORD; form.requestSubmit();
  } }, el("b", { text: account.name }), el("span", { text: account.role }), el("small", { text: account.note }))));
  document.getElementById("demoAccounts").hidden = false;
}

if (checkSetup(alertBox, form, { onSignIn: true })) {
  keepBox.checked = keepSignedIn();
  redirectIfAlreadySignedIn();
}

// Already signed in? Skip the form and go to the right page.
async function redirectIfAlreadySignedIn() {
  try {
    const { user, profile } = await getAccount();
    if (user && profile) {
      location.replace(profile.status === "active" ? homeFor(profile.role) : "account-status.html");
    }
  } catch (e) { /* stay on the form */ }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const emailError = validateEmail(emailInput.value);
  const passwordError = passwordInput.value ? "" : "Enter your password.";
  setFieldError(emailInput, emailError);
  setFieldError(passwordInput, passwordError);
  if (emailError || passwordError) {
    (emailError ? emailInput : passwordInput).focus();
    return;
  }

  setBusy(submitBtn, true, "Signing in…");
  try {
    setKeepSignedIn(keepBox.checked);          // decides where the login is stored
    await signIn(emailInput.value, passwordInput.value);

    const { profile } = await getAccount();
    if (!profile) {
      await signOut();
      throw new Error("Your account profile could not be found. Please contact the barangay office.");
    }
    location.replace(profile.status === "active" ? homeFor(profile.role) : "account-status.html");
  } catch (error) {
    showAlert(alertBox, error.message || "Something went wrong. Please try again.", "error");
    passwordInput.value = "";
    setBusy(submitBtn, false);
    passwordInput.focus();
  }
});
