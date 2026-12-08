// "My profile": edit your own name and phone; see your resident record (read-only).
import { app, registerRenderer, renderAll } from "./app.js";
import { setError, withBusy } from "../dom.js";
import * as api from "../data.js";
import { validateFullName, normalizeName } from "../validators.js";
import { toast } from "../shell.js";

const PHONE_PATTERN = /^(\+63|0)9[0-9]{9}$/;     // same rule as the database
const form = document.getElementById("profileForm");
const errorBox = document.getElementById("profileError");

function render() {
  if (!app.profile) return;
  if (document.activeElement !== document.getElementById("profileFullName")) {
    document.getElementById("profileFullName").value = app.profile.full_name || "";
  }
  if (document.activeElement !== document.getElementById("profilePhone")) {
    document.getElementById("profilePhone").value = app.profile.phone || "";
  }
  document.getElementById("profileEmail").textContent = app.profile.email;

  const r = app.resident;
  const info = document.getElementById("profileResidentInfo");
  if (!r) {
    info.textContent = "Your account is not linked to a resident record yet. The barangay office does this when they verify you.";
    return;
  }
  const name = [r.first_name, r.middle_name, r.last_name, r.suffix].filter(Boolean).join(" ");
  info.textContent = `${name} · ${r.street_address}, ${r.purok}`;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setError(errorBox, "");
  const fullName = normalizeName(document.getElementById("profileFullName").value);
  const phone = document.getElementById("profilePhone").value.replace(/[\s-]/g, "");

  const nameError = validateFullName(fullName);
  if (nameError) return setError(errorBox, nameError);
  if (phone && !PHONE_PATTERN.test(phone)) return setError(errorBox, "Enter a Philippine mobile number like 09123456789 or +639123456789.");

  await withBusy(document.getElementById("profileSubmit"), "Saving…", async () => {
    try {
      const saved = await api.updateMyProfile(app.profile.id, { fullName, phone: phone || null });
      app.profile = { ...app.profile, full_name: saved.full_name, phone: saved.phone };
      renderAll();
      toast("Your profile was updated.", "Saved");
    } catch (e) { setError(errorBox, e.message); }
  });
});

registerRenderer(render);
