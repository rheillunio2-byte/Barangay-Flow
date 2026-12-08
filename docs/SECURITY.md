# Security and privacy

This document describes how Barangay-Flow protects resident information, what it deliberately does not do, and the risks that remain. It describes the design as implemented. **None of it has yet been verified against a live Supabase project** (see [TESTING.md](TESTING.md)), and **the project has had no legal or compliance assessment and does not claim compliance with the Data Privacy Act of 2012 (RA 10173).** It follows privacy-by-design practices consistent with it; your barangay's Data Protection Officer should assess it before real use.

## 1. Principles

1. **The database decides, not the page.** Hiding a button is a convenience. Every permission is enforced by Row Level Security (RLS), guard triggers and function checks in PostgreSQL.
2. **Least privilege.** Each role sees only what its job needs. Officials and treasurers cannot read resident records at all.
3. **Collect little.** No government ID numbers, no card or bank details, no unnecessary fields.
4. **Aggregates, not people, in reports.**
5. **Everything important leaves a trace**, and the trace itself holds no personal data.
6. **Fail closed.** No policy means no access. Pending and suspended accounts get nothing.

## 1a. Demo mode

Demo mode (README) runs the app against a **fake backend in the browser** with **fictional** data. Its security properties are deliberately different from the real system:

- It is **opt-in** (a button on the login page) and **always labelled** (a badge on every page).
- It is **impossible on a configured site**: once `js/config.js` contains Supabase settings, the demo flag is ignored and any leftover demo data and demo session are removed. An automated browser test and a static check enforce this.
- It stores fictional accounts, **including their demo password in plain text**, and a demo session in the browser's local storage. That is acceptable only because nothing in it is real. Never enter real personal information, passwords or files in demo mode.
- It provides **no real protection**: there is no database, no Row Level Security and no server, so it proves nothing about the real rules.
- A site owner who does not want it can delete the `BarangayFlow/demo/` folder; with a configured site the demo button is never shown.

## 2. Who can read what

`✔` all records · `own` only their own · `–` nothing

| Data | Resident | Secretary | Treasurer | Official | Administrator |
|---|---|---|---|---|---|
| Accounts (profiles) | own | residents' + own | own | own | ✔ |
| Resident records, households | own | ✔ | – | – | ✔ |
| Document requests and history | own | ✔ | – | – | ✔ |
| Whether a request is paid | own payments | ✔ (yes/no only) | ✔ | – | ✔ |
| Concerns | own | ✔ | – | ✔ (reporter hidden) | ✔ |
| Concern notes | own, non-internal | ✔ | – | ✔ | ✔ |
| Uploaded files | own | ✔ | – | concern files | ✔ |
| Appointments | own | ✔ | – | – | ✔ |
| Payments | own | – | ✔ | – | ✔ |
| Announcements | published | ✔ | published | ✔ | ✔ |
| Activity log | – | – | – | – | ✔ |
| Reports (totals only) | – | population, requests, concerns, appointments | finance | population, requests, concerns, appointments | all |

Writes are narrower still: for example, a resident can only cancel their own pending request, a secretary can never record a payment, a treasurer can change only a document's fee, and nobody can edit or delete a payment, an audit entry or a status history row.

## 3. Controls

**Authentication and accounts**
- Supabase Auth with e-mail confirmation (keep **Confirm email** on). Passwords are never stored by this project.
- New accounts are always `resident` + `pending`; the role is never taken from user input. Nobody can change their own role or status, administrators included (prevents lock-out and self-promotion).
- There is no built-in admin password; the first administrator is created in the SQL Editor.
- Wrong password and unknown e-mail give the same message; the "forgot password" answer is identical whether or not an account exists.
- Sessions persist across refreshes; sign-out ends the session; the app signs out after 30 minutes of inactivity; signing out in another tab signs out this one.
- Staff and residents sign in with the same system; every protected page asks the server who is signed in and re-checks status and role.

**Database**
- RLS on all 18 tables; every policy applies to `authenticated` only; signed-out visitors have no privileges (verified by the static checks).
- Guard triggers enforce allowed status transitions, immutable fields, "payment before release", appointment capacity (with a lock to prevent double booking), void-only payments and unique official-receipt numbers.
- Every `security definer` function pins its `search_path`. Only ten functions are callable by signed-in users; trigger and internal functions are not (verified by the static checks).
- Migrations never delete or drop data.

**Files**
- Private bucket, JPG/PNG/PDF only, 5 MB. The page checks the file's real type from its first bytes, so a program renamed to `.png` is refused before anything is created.
- Stored under the uploader's own folder with a random name; opened only through links that expire after one minute; storage policies reuse the table rules, so staff can open only files they could already see.

**Front end**
- User text is inserted as text, never as HTML: there is no `innerHTML`, `eval` or inline script in the code (verified by the static checks), and tests confirm hostile text is displayed literally.
- A strict Content-Security-Policy (`vercel.json`): scripts only from the site and one pinned CDN, no inline scripts, connections only to the site and Supabase, no framing. All browser tests run under it and fail on any violation.
- No secrets in the code; only the public anon key is used (verified by the static checks).
- CSV exports defuse spreadsheet formulas (`=`, `+`, `-`, `@`).

**Accountability**
- The activity log records status changes, payments, account changes, resident edits, exports and prints. It stores identifiers and values such as `approved → released`, never names, addresses or contact details.
- Exports and prints are logged **before** the file is produced; if logging fails, nothing is produced.

## 4. Personal data inventory

| Data | Where | Purpose | Notes |
|---|---|---|---|
| Name, e-mail, mobile number | `profiles` | Account, contact | Name from sign-up; mobile optional |
| Name, birthdate, sex, civil status, address, purok, mobile, occupation, residency date, status | `residents` | Identify the resident, produce certificates, population statistics | Only what barangay services need; no ID numbers |
| Purpose, pickup preference, staff remarks, supporting files | requests, storage | Process a document request | Files are optional |
| Concern details, location, photos/PDFs, notes | concerns, storage | Handle a community concern | Confidential: owner and handling staff only |
| Appointment date, service, notes | appointments | Booking | |
| Payer name, amount, method, reference and official-receipt numbers | payments | Record collections | No card or bank credentials |
| Actor id, action, record id, counts | audit log | Accountability | No personal details |

## 5. Data subject rights and retention (honest status)

- **Access and correction:** residents can see their own records and edit their name and mobile number; staff correct other fields (the screen tells residents to visit the barangay hall).
- **Erasure / blocking, retention limits, data portability, breach notification:** **not implemented in the app.** An administrator can act in the database, but there is no retention schedule, deletion tool or breach workflow. These should be defined with your Data Protection Officer.
- **Consent / notice:** the registration form shows a short notice and requires a confirmation. A fuller notice template is in [PRIVACY_NOTICE_TEMPLATE.md](PRIVACY_NOTICE_TEMPLATE.md).

## 6. Known risks and limitations

| Risk | Status |
|---|---|
| The database rules have never been run on a real instance | **Open. Highest priority.** Use [TESTING.md](TESTING.md) and `supabase/tests/rls_probes.sql` |
| A signed-in browser stores its session token in browser storage. Script injection could steal it | Mitigated by the CSP and by never inserting HTML; not eliminated. "Keep me signed in" is off by default, and the token is then kept only until the tab closes |
| Uploaded files are not scanned for malware; the storage server checks the *declared* type, while the page checks the real contents | Open. Staff should open files with care |
| No multi-factor authentication | Open. Supabase supports it; the app does not use it yet |
| Brute-force and abuse protection is whatever Supabase provides | Open. Configure CAPTCHA and rate limits in Supabase for real use |
| An administrator can see and export a great deal | By design; mitigated by logging, but not prevented. Limit the number of administrators |
| Staff can export resident or payment lists | Warned, logged, formula-safe; cannot be prevented once permitted |
| The Supabase library is loaded from a CDN without a Subresource Integrity hash (it is pinned to an exact version) | Open. Add an `integrity` attribute after verifying the file, or self-host it |
| Denial of service, backups and disaster recovery | Not addressed by the app. Use Supabase backups and your host's protections |
| The fake backend (`BarangayFlow/demo/`) used by the demo and the tests imitates the rules; it can be wrong | Why live verification is required |

## 7. Reporting a problem

Please report suspected vulnerabilities privately to the project owner (see the repository) rather than in a public issue, with steps to reproduce and no real personal data.
