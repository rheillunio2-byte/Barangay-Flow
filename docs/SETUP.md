# Setting up Barangay-Flow with Supabase

Barangay-Flow is a static HTML/CSS/JavaScript site. All data, login and
access rules live in your own Supabase project. You need a free Supabase
account and about 15 minutes.


## Just want to look around? (no setup)

You do not need Supabase to see the system. Serve the website folder and use **demo mode**:

```powershell
# Windows (PowerShell), from the BarangayFlow folder
python -m http.server 8080
```
```bash
# macOS / Linux, from the BarangayFlow folder
python3 -m http.server 8080
```

Open `http://localhost:8080/login.html` and click **Try the demo**. It uses fictional data stored only in your browser, and the demo password is `Demo1234`. It is not the real system and is not a test of the database. Details are in the README. When you are ready for real use, follow the steps below.

## 1. Create the Supabase project

1. Sign in at supabase.com and create a new project. Save the database password somewhere safe.
2. Wait for the project to finish provisioning.

## 2. Run the database migrations

Open **SQL Editor** and run these files **in order**, each one fully:

| Order | File | What it does |
|---|---|---|
| 1 | `supabase/migrations/0001_core_schema.sql` | Tables, constraints, indexes, reference numbers |
| 2 | `supabase/migrations/0002_security_rls.sql` | Roles, guard triggers, Row Level Security, RPC functions |
| 3 | `supabase/migrations/0003_appointments.sql` | Booking rules, availability, conflict prevention |
| 4 | `supabase/migrations/0004_storage_seed_grants.sql` | Private upload bucket, starter data, privilege hardening |
| 5 | `supabase/migrations/0005_staff_support.sql` | Lets the staff app record exports and certificate printing in the activity log |
| 6 | `supabase/migrations/0006_payments.sql` | Official receipt numbers, fee-coverage rule for request payments, payment status lookup, payment audit events |
| 7 | `supabase/migrations/0007_reports.sql` | The `report_summary` function behind the dashboard and reports (totals only, shaped by role) |

They are written for a fresh project and are not re-runnable. If one fails, note the exact error
text (see [Troubleshooting](#troubleshooting)), fix the cause, and if needed reset the database or
create a new project before running again. **These migrations have not yet been run against a real
Supabase project during development**, so an error here is valuable information: please report it.

## 3. Configure authentication

In **Authentication**:

- **Providers > Email**: keep enabled. Keep **Confirm email** ON for real use.
- **Password policy** (Sign In / Providers settings): set the minimum length to **8** and require letters and digits, matching the sign-up form. Turn on leaked-password protection if your plan offers it.
- **URL Configuration**: set **Site URL** to your deployed address (for local testing, the address you serve the site from). Add these to **Redirect URLs**, using your own address:
  - `https://YOUR-SITE/login.html` (email confirmation lands here)
  - `https://YOUR-SITE/reset-password.html` (password reset link)
  - for local testing also `http://localhost:8080/login.html` and `http://localhost:8080/reset-password.html`
- **Sign-ups**: leave enabled so residents can register. New accounts are always created as `resident` with status `pending` and cannot do anything until a secretary or administrator verifies them.
- **Email sending**: Supabase's built-in email is heavily rate limited and meant for testing. For real use, configure your own SMTP provider.
- **Session lifetime**: the app also signs users out after 30 minutes without activity. Supabase's own session settings (JWT expiry, time-boxed sessions) are in Authentication > Sessions where your plan allows.

## 4. Create the first administrator

There is deliberately no admin password in the code. Instead:

1. Register normally through the app (or **Authentication > Users > Add user**).
2. In the SQL Editor, run (replace the email):

```sql
update public.profiles
   set role = 'admin', status = 'active'
 where email = 'you@example.com';
```

This works because the SQL Editor is a trusted context. Inside the app,
nobody can change their own role.

Other staff: have them register, then an administrator opens **Accounts & roles** in the staff
workspace, sets their role and changes their status to **Active**. (You can also run the SQL above
with `'secretary'`, `'treasurer'` or `'official'`.)

Residents: after they register, a secretary or administrator opens **Verify accounts**, confirms the
person's identity by an approved method, and links the account to the right resident record (add the
record first on **Residents** if it does not exist).

## 5. Connect the front end

Open `BarangayFlow/js/config.js` and fill in **Project URL** and the **anon public** key
(Project Settings > API). Do **not** use the `service_role` key.

## 6. Run locally

Any static server works, for example:

```bash
cd BarangayFlow
python3 -m http.server 8080        # on Windows use: python -m http.server 8080
# open http://localhost:8080/login.html
```

Add `http://localhost:8080` to Supabase **Redirect URLs** while testing.

## 7. Deploy (Vercel)

The repository includes `vercel.json` (serves the `BarangayFlow` folder and sets
security headers, including a strict Content-Security-Policy). Import the GitHub repo in Vercel with
the framework preset **Other** and no build command. Then add your Vercel address to Supabase
**Site URL** and **Redirect URLs**.

`js/config.js` must be committed with your Project URL and **anon** key for the deployed site to work.
That is safe because the anon key only works together with the Row Level Security rules; the
`service_role` key must never be committed. If you use a different static host, copy the headers from
`vercel.json` (the site is designed to run under that policy, and the browser tests enforce it).

## 8. Verify it works (do not skip)

Everything in this repository has been tested against a *fake* Supabase client, not a real one. Before
real use, work through **[TESTING.md](TESTING.md)**: it checks sign-in and e-mail delivery, the access
rules for every role (with queries in `supabase/tests/rls_probes.sql`), file uploads, concurrent
appointment booking, payments and the report totals.

## Check the report totals yourself (part of step 8)

The dashboard and reports are calculated by one database function, `report_summary`. It was written
without being run against a real database, so please check it once with your own data.

1. Find an administrator's user id: **Authentication > Users**, copy the UUID of the admin you created.
2. In the **SQL Editor** run the following (replace the UUID and the dates). It pretends to be that
   administrator for this one query and changes nothing:

```sql
begin;
select set_config('request.jwt.claims',
  json_build_object('sub', 'PASTE-ADMIN-UUID-HERE', 'role', 'authenticated')::text, true);
set local role authenticated;
select jsonb_pretty(public.report_summary(date '2026-11-01', current_date));
rollback;
```

3. Compare a few numbers with plain counts, for example:

```sql
select count(*) from public.residents where status = 'active';                       -- population.total
select status, count(*) from public.document_requests
 where created_at >= '2026-11-01'::timestamp at time zone 'Asia/Manila' group by status;  -- requests.by_status
select coalesce(sum(amount), 0) from public.payments
 where status = 'recorded' and paid_at >= '2026-11-01'::timestamp at time zone 'Asia/Manila';  -- finance.collected
```

If any number differs, or the function returns an error, please report it with the output.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| A migration stops with `type ... already exists` or `relation ... already exists` | It was already run. The migrations are not re-runnable: use a fresh project or reset the database |
| `permission denied` creating policies on `storage.objects` (migration 0004) | Create the three policies from `0004_storage_seed_grants.sql` in **Storage > Policies** instead, then run the rest of that file |
| Login page says "not connected to a database" | `js/config.js` is empty or has a typo (reload after fixing), or you have not connected one yet: use **Try the demo** meanwhile |
| Sign-up works but no e-mail arrives | Supabase's built-in e-mail is rate limited; configure SMTP (step 3) or check spam |
| Confirmation or reset link opens an error page | The address is missing from **Redirect URLs**, or the link expired |
| "We could not load your account" after login | A migration did not complete (no `profiles` table or policy). Re-check step 2 |
| A resident sees "Waiting for verification" forever | Normal until a secretary or administrator verifies the account on **Verify accounts** |
| Uploads fail | The `private-uploads` bucket or its policies are missing (migration 0004) |
| Page is blank or buttons do nothing on your own host | The browser console shows a Content-Security-Policy error: copy the headers from `vercel.json` |

## Before real use

- **Official receipts.** Barangay collections must be acknowledged with official receipts from your accountable forms, following your barangay's accounting rules. Barangay-Flow records payments and has a field for the official receipt number, but it does **not** issue official receipts, and its printouts say so. Have your treasurer and municipal accountant confirm how to use it alongside your current process.
- **Fees.** The fees in the starter data are samples. The treasurer sets the real ones on the **Document fees** screen.
- **Content.** Replace the sample document wording with your barangay's approved text, and set your barangay name in `config.js`.
- **Privacy.** Adapt [PRIVACY_NOTICE_TEMPLATE.md](PRIVACY_NOTICE_TEMPLATE.md), publish it, and have your Data Protection Officer review the system and its data handling. This project follows privacy-by-design practices but has had no legal or compliance assessment.
- **Hosting choices.** Pick the Supabase region deliberately (it decides where the data is stored), enable backups, and configure your own SMTP provider.
- **People.** Decide who is the administrator, how staff are identified before they get roles, and how a resident's identity is confirmed before you verify them.
- **Known gaps.** Read the "Known limitations" in the README, especially: no data-retention tool, no multi-factor authentication, no virus scanning of uploads.
