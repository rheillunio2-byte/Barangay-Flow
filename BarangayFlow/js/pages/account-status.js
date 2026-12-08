// Shown to signed-in accounts that are not active yet (pending) or are suspended.
import { getAccount, signOut, homeFor } from "../auth.js";
import { showAlert } from "../ui.js";
import { isConfigured } from "../supabaseClient.js";

const title = document.getElementById("statusTitle");
const text = document.getElementById("statusText");
const alertBox = document.getElementById("alert");
const refreshBtn = document.getElementById("refreshBtn");
const logoutBtn = document.getElementById("logoutBtn");

logoutBtn.addEventListener("click", async () => {
  await signOut();
  location.replace("login.html");
});
refreshBtn.addEventListener("click", () => location.reload());

async function load() {
  if (!isConfigured) { location.replace("login.html"); return; }
  try {
    const { user, profile } = await getAccount();
    if (!user) { location.replace("login.html"); return; }
    if (!profile) {
      title.textContent = "Account not found";
      text.textContent = "We could not find your account profile. Please contact the barangay office.";
      return;
    }
    if (profile.status === "active") { location.replace(homeFor(profile.role)); return; }

    if (profile.status === "suspended") {
      title.textContent = "Account suspended";
      text.textContent = "Your account is currently suspended. Please contact the barangay office for help.";
    } else {
      title.textContent = "Waiting for verification";
      text.textContent = "Your account has been created. The barangay office needs to verify it and link it to your " +
        "resident record before you can use services. Please contact the barangay office if this takes long. " +
        "You can come back and check again at any time.";
      refreshBtn.hidden = false;
    }
  } catch (error) {
    title.textContent = "Something went wrong";
    text.textContent = "";
    showAlert(alertBox, "We could not load your account. Check your connection and try again.", "error");
    refreshBtn.hidden = false;
  }
}
load();
