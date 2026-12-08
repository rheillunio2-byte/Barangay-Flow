// Simple input checks. Each function returns "" when the value is fine,
// or a message to show the user. (The database checks everything again.)

export function validateEmail(value) {
  const v = (value || "").trim();
  if (!v) return "Enter your email address.";
  if (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return "Enter a valid email address.";
  return "";
}

export function validatePassword(value) {
  const v = value || "";
  if (v.length < 8) return "Use at least 8 characters.";
  // Passwords longer than 72 bytes are not safely supported by the hashing method.
  if (new TextEncoder().encode(v).length > 72) return "Use 72 characters or fewer.";
  if (!/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) return "Include at least one letter and one number.";
  return "";
}

export function normalizeName(value) {
  return (value || "").trim().replace(/\s+/g, " ");
}

export function validateFullName(value) {
  const v = normalizeName(value);
  if (v.length < 2) return "Enter your full name.";
  if (v.length > 120) return "That name is too long.";
  return "";
}
