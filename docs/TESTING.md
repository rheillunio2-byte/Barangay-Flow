# Testing

Two kinds of checking exist, and they answer different questions.

1. **Automated tests** (in `tests/`): do the pages and logic work, and do they show the right data to the right role, *assuming* the database behaves as designed?
2. **Live verification** (this document, section 2): does the *real* Supabase project actually behave as designed?

The automated tests are a strong safety net for the front end. They are **not** evidence about the database, because they run against a fake Supabase backend (`BarangayFlow/demo/demo-supabase.js`, the same one demo mode uses) that imitates the database rules. If the real SQL differs from the fake, only live verification will find it.

## 1. Automated tests

```bash
node --test tests/validators.test.mjs tests/logic.test.mjs     # no dependencies
node tests/static-checks.mjs                                    # no dependencies

cd tests && npm install && npx playwright install chromium      # one-time, for browser tests
npm test                                                        # all suites, about 6 minutes
```

| Suite | Count | What it covers |
|---|---|---|
| `validators`, `logic` (unit) | 26 | Input rules, Philippine-time dates, office-hours maths, file-type detection, CSV safety, exact money arithmetic, card-number filter, report month/merge helpers, chart scaling |
| `static-checks` | 33 | Scans the code, SQL and documentation: no `innerHTML`/`eval`/inline scripts, no secrets or `service_role`, CDN pinned, hosts allowed by the CSP, security headers present, RLS on every table, every policy `authenticated`-only, only the intended 10 functions callable, no destructive migrations, bucket private; demo mode is gated and labelled, every documentation link resolves and the numbers in the README match the code; the README still states that the database is unverified. *Proven able to fail by deliberately breaking rules in a scratch copy.* |
| `auth-ui` | 21 | Login, wrong/unknown credentials, registration, password reset, role redirects, protected pages, pending/suspended accounts, idle sign-out |
| `resident-ui` | 21 | Resident screens, privacy between residents, validation, uploads, appointments (full slots, limits), profile, XSS, phone layout |
| `staff-ui` | 26 | Role menus, queue, residents (paging, duplicates, export), verification, requests, certificate printing (including the real print output), concerns, appointments, announcements, services, accounts, schedule, audit log |
| `payments-ui` | 19 | Recording, fee coverage, duplicate OR numbers, voiding, filters, exact totals, print, export, treasurer fee editing |
| `reports-ui` | 21 | Role-shaped dashboards and report tabs, figures checked against hand-calculated data, filters, exports without names |
| `demo-ui` | 14 | Demo mode: the offer on the login page, sign-in shortcuts for every role, works with the Supabase library blocked, rich data loads on every screen, figures are real calculations, a full workflow, honest messages, uploads, persistence, Reset and Exit, **and that demo mode cannot run on a configured site** |
| `journey-ui` | 1 | One story across all five roles: register → verify → request → approve → blocked release → pay → print → release → concern → official handles → admin reports |

All browser tests are served with the **same security headers as `vercel.json`** and fail on any Content-Security-Policy violation, page error or unhandled exception. Screenshots land in `tests/screenshots/` (ignored by git) and `docs/screenshots/` (`npm run screenshots`, from fictional data).

**What these do not prove:** real Supabase Auth behaviour and e-mail delivery; that the SQL migrations run cleanly; that RLS, triggers and functions behave exactly like the fake; real storage and signed links; real concurrency; real hosting behaviour.

## 2. Live verification checklist

Do this once on a **fresh, throwaway Supabase project** before trusting the system, and again after any change to the migrations. Record the result of every row. Anything that does not match is a bug to fix before real use.

Create these test accounts first (register through the app, then assign roles with the SQL in [SETUP.md](SETUP.md)): one **administrator**, **secretary**, **treasurer**, **official**, two verified **residents** (A and B, each linked to a resident record) and one **pending** sign-up.

### A. Database setup

| # | Step | Expected | Result |
|---|---|---|---|
| A1 | Run migrations `0001`–`0007` in order | Each finishes without error | |
| A2 | Run section 0 of `supabase/tests/rls_probes.sql` | 0a no rows; 0b no rows; 0c exactly the 10 listed functions; 0d bucket private, 5 MB | |
| A3 | `select count(*) from public.document_types;` | 5 sample services | |
| A4 | `select count(*) from public.office_hours;` | 7 rows (Mon–Fri open) | |
| A5 | Run the report check in [SETUP.md](SETUP.md) and compare 3 totals with plain counts | Numbers match | |

### B. Authentication

| # | Step | Expected | Result |
|---|---|---|---|
| B1 | Register a new person on `register.html` | Neutral "check your e-mail" message; a `pending` resident profile appears in `profiles` | |
| B2 | Open the confirmation e-mail link | Lands on `login.html` | |
| B3 | Sign in before verification | "Waiting for verification" page; typing `index.html` returns to it | |
| B4 | Wrong password, and an unknown e-mail | The same message for both | |
| B5 | Forgot password → open the e-mail link → set a new password | Form appears only via the link; afterwards old password fails, new works; an expired link shows an explanation | |
| B6 | Sign in, refresh, close and reopen the tab (with and without "Keep me signed in") | Refresh keeps you in; reopening keeps you in only if the box was ticked | |
| B7 | Sign out; press Back | Protected page redirects to sign-in | |
| B8 | Sit idle 30 minutes | Signed out with an explanation | |
| B9 | Try `staff.html` as a resident and `index.html` as staff | Redirected to the right home | |

### C. Access rules (the most important block)

| # | Step | Expected | Result |
|---|---|---|---|
| C1 | Run blocks 1 to 6 of `supabase/tests/rls_probes.sql` (each separately) | Every "EXPECT" matches, including each "EXPECT: ERROR" | |
| C2 | As resident A in the app, open B's request via a guessed id in the browser console (`supabase.from('document_requests').select()`) | Only A's rows | |
| C3 | As the official, confirm Concerns shows "Kept private" for the reporter | Yes | |
| C4 | As the treasurer, open Reports | Only Monthly activity and Finance tabs | |
| C5 | Run the `curl` in probe 0e with only the anon key | No rows | |

### D. Workflows

Repeat the automated **journey** by hand with real accounts: verify a resident, submit a request, approve, try to release before payment (refused), record payment as the treasurer, release, print the certificate, submit and resolve a concern, check the resident's notifications and the admin's activity log and reports.

| # | Step | Expected | Result |
|---|---|---|---|
| D1 | Full journey above | Every step works; notifications appear for the resident | |
| D2 | Request with fee, underpay in the payment form | Refused (the amount must cover the fee) | |
| D3 | Void the payment, then try to release | Release refused again | |
| D4 | Reuse an official-receipt number, even from a voided payment | Refused | |
| D5 | Reject a request without a message | Refused | |

### E. Files

| # | Step | Expected | Result |
|---|---|---|---|
| E1 | Upload a JPG, a PNG and a PDF under 5 MB to a concern | Accepted; the secretary and official can open them | |
| E2 | Upload an `.exe` renamed to `.png`; a 6 MB file | Both refused before anything is created | |
| E3 | Copy a file's signed link, wait over a minute, open it | Link no longer works | |
| E4 | As resident B, try to open resident A's file path | Denied | |

### F. Appointments (concurrency)

| # | Step | Expected | Result |
|---|---|---|---|
| F1 | Set "Bookings allowed per slot" to 1. In two browsers (two residents), pick the same slot and press Book at the same moment | Exactly one succeeds; the other gets "slot is already full" | |
| F2 | Book on a closed date or inside the lunch break by editing the request in the console | Refused by the database | |
| F3 | Book more than the allowed number of upcoming appointments | Refused with an explanation | |

### G. Deployment

| # | Step | Expected | Result |
|---|---|---|---|
| G1 | Open the deployed site with the browser console open | No Content-Security-Policy errors, no failed requests other than fonts | |
| G2 | Check response headers (e.g. browser Network tab) | CSP, X-Frame-Options, nosniff, Referrer-Policy present | |
| G3 | Open the site on a phone | Every screen fits; the menu icons work; forms are usable | |
| G4 | Confirm `js/config.js` on the host contains the anon key and no `service_role` key | Yes | |

### H. Sign-off

Record the date, the tester, the Supabase region and any deviation. Keep the filled checklist with your project records.

## 3. When you change something

- Change a migration? Never edit one that has been applied: add a new numbered file, and re-run sections A and C on a fresh project.
- Change the front end? Run `npm test` and `node tests/static-checks.mjs`.
- Add a table? It needs RLS, at least one `authenticated` policy, and a probe in `rls_probes.sql`.
