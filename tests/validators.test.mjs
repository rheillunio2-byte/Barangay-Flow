// Run with:  node --test tests/validators.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { validateEmail, validatePassword, validateFullName, normalizeName } from "../BarangayFlow/js/validators.js";

test("email: empty and malformed are rejected", () => {
  assert.notEqual(validateEmail(""), "");
  assert.notEqual(validateEmail("   "), "");
  assert.notEqual(validateEmail("maria"), "");
  assert.notEqual(validateEmail("maria@"), "");
  assert.notEqual(validateEmail("maria@host"), "");
  assert.notEqual(validateEmail("a b@host.com"), "");
  assert.notEqual(validateEmail("a@" + "b".repeat(260) + ".com"), "");
});
test("email: valid addresses pass (with surrounding spaces)", () => {
  assert.equal(validateEmail("maria@example.com"), "");
  assert.equal(validateEmail("  maria.santos+bf@mail.example.ph "), "");
});
test("password: length, letter and number rules", () => {
  assert.notEqual(validatePassword(""), "");
  assert.notEqual(validatePassword("short1"), "");
  assert.notEqual(validatePassword("onlyletters"), "");
  assert.notEqual(validatePassword("12345678"), "");
  assert.equal(validatePassword("Passw0rd1"), "");
  assert.equal(validatePassword("a1".repeat(36)), "");          // 72 chars ok
  assert.notEqual(validatePassword("a1".repeat(37)), "");       // 74 chars too long
  assert.notEqual(validatePassword("é1".repeat(30)), "");       // 120 bytes: over the 72-byte limit
});
test("full name: trimmed, collapsed, length-limited", () => {
  assert.notEqual(validateFullName(""), "");
  assert.notEqual(validateFullName(" a "), "");
  assert.equal(validateFullName("Maria Santos"), "");
  assert.notEqual(validateFullName("x".repeat(121)), "");
  assert.equal(normalizeName("  Maria   de  la Cruz "), "Maria de la Cruz");
});
