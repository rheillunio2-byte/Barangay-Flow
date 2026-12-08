# Changelog

All notable changes. The project was built in phases on top of the original static prototype.

## 1.1.0: demo mode

- **Demo mode.** The sign-in page no longer dead-ends when no database is connected: "Try the demo" runs the whole app against a fake in-browser backend with fictional data, with one-click sign-in for every role, a badge on every page, Reset and Exit. It is opt-in, always labelled, works offline, and cannot run on a site that has real Supabase settings (tested and statically checked).
- One shared fake backend (`BarangayFlow/demo/`) now serves both demo mode and the tests.
- The not-connected message on the sign-in page is now neutral and says what to do.
- 14 new browser tests and 3 new static checks; Windows commands in the docs.

## 1.0.0 (release candidate): complete in code, awaiting live verification

### Phase 8: verification and documentation
- Browser tests now run under the real Content-Security-Policy and fail on any violation.
- 30 static security checks (proven able to fail); end-to-end journey test across all five roles.
- Fixed: certificate header text could print faint (inherited colour); resident app was missing `noindex`; two code-hygiene items in the auth pages.
- New README, SECURITY, TESTING (with a live-verification checklist), privacy-notice template, and `supabase/tests/rls_probes.sql`.

### Phase 7: dashboards and reports
- Role-based dashboard; reports (monthly, population, requests, concerns, appointments, finance, activity) with filters and logged CSV export; totals computed in the database by `report_summary`, shaped by role, never containing names.

### Phase 6: payments
- Manual payment recording with official-receipt numbers, fee-coverage rule, void-only records, treasurer fee editing, printable internal payment records, CSV export, payment status for secretaries and residents.

### Phase 5: staff workspace
- Request review and release, certificate printing, resident records and households, account verification, concerns with internal notes, appointments and closures, announcements, document services, accounts and roles, office schedule, activity log.

### Phase 4: resident features
- Live document requests, private concerns with uploads, real appointment booking, announcements, notifications, profile. Removed the fake admin screen from the resident app.

### Phase 3: authentication
- Sign-in, registration, password reset, role-based redirects, route guards, pending/suspended handling, idle sign-out.

### Phase 2: database
- 18 tables, Row Level Security, guard triggers, appointment rules, private storage, starter data, privilege hardening.

### Phase 1: foundation
- Removed decorative animation and third-party image dependency, accessibility basics, configuration, hosting headers.

## 0.1.0: original prototype
- Static HTML/CSS/JS interface with sample data and no backend.
