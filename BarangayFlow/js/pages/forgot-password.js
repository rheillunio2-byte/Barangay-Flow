// Asks Supabase to email a reset link. The answer is the same whether or
// not the email has an account, so the form cannot be used to find accounts.
import { requestPasswordReset } from "../auth.js";
import { isDemo } from "../supabaseClient.js";
import { validateEmail } from "../validators.js";
import { showAlert, hideAlert, setBusy, setFieldError, checkSetup } from "../ui.js";

const form = document.getElementById("forgotForm");
const alertBox = document.getElementById("alert");
const emailInput = document.getElementById("email");
const submitBtn = document.getElementById("submitBtn");

checkSetup(alertBox, form);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const emailError = validateEmail(emailInput.value);
  setFieldError(emailInput, emailError);
  if (emailError) { emailInput.focus(); return; }

  setBusy(submitBtn, true, "Sending…");
  try {
    await requestPasswordReset(emailInput.value);
    showAlert(alertBox, isDemo
      ? "Demo: no e-mail is sent, so there is no reset link. In the real system a link would arrive by e-mail."
      : "If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.", "success");
    form.hidden = true;
  } catch (error) {
    showAlert(alertBox, error.message, "error");
    setBusy(submitBtn, false);
  }
});
