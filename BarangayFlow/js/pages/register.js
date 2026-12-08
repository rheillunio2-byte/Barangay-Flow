// Resident registration. New accounts are always "resident" and "pending";
// the database sets that, nothing sent from this page can change it.
import { signUp } from "../auth.js";
import { isDemo } from "../supabaseClient.js";
import { validateEmail, validatePassword, validateFullName, normalizeName } from "../validators.js";
import { showAlert, hideAlert, setBusy, setFieldError, initPasswordToggles, checkSetup } from "../ui.js";

const form = document.getElementById("registerForm");
const alertBox = document.getElementById("alert");
const doneBox = document.getElementById("doneBox");
const nameInput = document.getElementById("fullName");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const confirmInput = document.getElementById("confirm");
const agreeBox = document.getElementById("agree");
const agreeError = document.getElementById("agree-error");
const submitBtn = document.getElementById("submitBtn");

initPasswordToggles();
checkSetup(alertBox, form);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const problems = [
    [nameInput, validateFullName(nameInput.value)],
    [emailInput, validateEmail(emailInput.value)],
    [passwordInput, validatePassword(passwordInput.value)],
    [confirmInput, confirmInput.value === passwordInput.value ? "" : "The passwords do not match."]
  ];
  problems.forEach(([input, message]) => setFieldError(input, message));
  agreeError.textContent = agreeBox.checked ? "" : "Please confirm that you have read this.";

  const firstProblem = problems.find(([, message]) => message);
  if (firstProblem || !agreeBox.checked) {
    (firstProblem ? firstProblem[0] : agreeBox).focus();
    return;
  }

  setBusy(submitBtn, true, "Creating account…");
  try {
    const result = await signUp(normalizeName(nameInput.value), emailInput.value, passwordInput.value);
    if (result.session) {
      // Email confirmation is switched off in Supabase: already signed in, waiting for verification.
      location.replace("account-status.html");
      return;
    }
    // Same message whether or not the email already had an account.
    form.hidden = true;
    doneBox.hidden = false;
    doneBox.className = "auth-alert auth-alert-success";
    doneBox.setAttribute("role", "status");
    doneBox.textContent = isDemo
      ? `Demo: no e-mail is sent. Your account was created in this browser and is waiting for verification. Sign in as the Secretary (ana@demo.test) to verify it, then sign in as ${emailInput.value.trim()}.`
      : "Almost done. If this email can be registered, we have sent a confirmation link to it. " +
      "After you confirm, the barangay office will verify your account before you can use services.";
  } catch (error) {
    showAlert(alertBox, error.message, "error");
    setBusy(submitBtn, false);
  }
});
