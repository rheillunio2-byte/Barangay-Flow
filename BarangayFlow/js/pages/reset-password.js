// Page opened from the reset link in the email.
// The form only appears after Supabase confirms the link is valid.
import { supabase } from "../supabaseClient.js";
import { updatePassword, signOut } from "../auth.js";
import { validatePassword } from "../validators.js";
import { showAlert, hideAlert, setBusy, setFieldError, initPasswordToggles, checkSetup } from "../ui.js";

const form = document.getElementById("resetForm");
const waiting = document.getElementById("waiting");
const alertBox = document.getElementById("alert");
const passwordInput = document.getElementById("password");
const confirmInput = document.getElementById("confirm");
const submitBtn = document.getElementById("submitBtn");

initPasswordToggles();

let linkIsValid = false;

function showLinkProblem() {
  waiting.hidden = true;
  form.hidden = true;
  showAlert(alertBox,
    "This reset link is invalid or has expired. Please request a new one from the Forgot password page.", "error");
}

if (checkSetup(alertBox, null)) {
  waiting.hidden = false;

  // Supabase tells us when the link in the address bar is a valid recovery link.
  supabase.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") {
      linkIsValid = true;
      waiting.hidden = true;
      form.hidden = false;
      passwordInput.focus();
    }
  });

  // Expired links come back with an error in the address.
  const fromLink = new URLSearchParams(location.hash.slice(1));
  if (fromLink.get("error") || fromLink.get("error_code")) {
    showLinkProblem();
  } else {
    setTimeout(() => { if (!linkIsValid) showLinkProblem(); }, 3000);
  }
} else {
  waiting.hidden = true;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const passwordError = validatePassword(passwordInput.value);
  const confirmError = confirmInput.value === passwordInput.value ? "" : "The passwords do not match.";
  setFieldError(passwordInput, passwordError);
  setFieldError(confirmInput, confirmError);
  if (passwordError || confirmError) {
    (passwordError ? passwordInput : confirmInput).focus();
    return;
  }

  setBusy(submitBtn, true, "Saving…");
  try {
    await updatePassword(passwordInput.value);
    await signOut();                           // make them sign in with the new password
    location.replace("login.html?reset=1");
  } catch (error) {
    showAlert(alertBox, error.message, "error");
    setBusy(submitBtn, false);
  }
});
