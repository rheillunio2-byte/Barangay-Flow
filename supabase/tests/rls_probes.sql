-- =====================================================================
-- Barangay-Flow | supabase/tests/rls_probes.sql
-- Checks, on a LIVE Supabase project, that each role can see and do only what it should.
--
-- STATUS: written but NEVER RUN. If a probe does not behave as described, that is a finding:
-- please report it (with the output) before using the system for real.
--
-- HOW TO USE
-- 1. Run migrations 0001-0007 and create test accounts (register through the app, then give
--    them roles with the SQL in docs/SETUP.md). You need, at minimum:
--      ADMIN, SECRETARY, TREASURER, OFFICIAL, RESIDENT_A (verified, with a request, a concern
--      and an appointment), RESIDENT_B (verified, with a request and a concern), PENDING (a new,
--      unverified sign-up).
-- 2. Authentication > Users: copy each user's UUID and replace the <PLACEHOLDERS> below.
-- 3. Run each numbered block SEPARATELY in the SQL Editor. Every block ends with ROLLBACK, so
--    nothing is changed. Blocks marked "EXPECT: ERROR" PASS when they fail with the message shown.
--    (A block that errors part-way is fine; the transaction is rolled back automatically.)
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. Structure (run as the default SQL Editor user)
-- ---------------------------------------------------------------------
-- 0a. Every table has Row Level Security.            EXPECT: no rows
select tablename from pg_tables where schemaname = 'public' and not rowsecurity;

-- 0b. Signed-out visitors (anon) have no access.     EXPECT: no rows (both queries)
select table_name, privilege_type from information_schema.role_table_grants
 where grantee = 'anon' and table_schema = 'public';
select routine_name, grantee from information_schema.routine_privileges
 where routine_schema = 'public' and grantee in ('anon', 'PUBLIC');

-- 0c. Exactly these 10 functions are callable by signed-in users.
--     EXPECT: current_app_role, find_request_for_payment, get_available_slots, has_any_role,
--             log_client_event, my_resident_id, report_summary, request_payment_status,
--             search_residents_basic, verify_resident_account
select distinct routine_name from information_schema.routine_privileges
 where routine_schema = 'public' and grantee = 'authenticated' order by 1;

-- 0d. The upload bucket is private.                  EXPECT: public = false, 5242880, three types
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'private-uploads';

-- 0e. Signed-out REST access (run in a terminal, not in SQL). EXPECT: an error such as
--     "permission denied for table residents" or an empty list, NEVER any rows:
--   curl "https://<PROJECT>.supabase.co/rest/v1/residents?select=*" -H "apikey: <ANON KEY>"


-- ---------------------------------------------------------------------
-- 1. RESIDENT A: only their own things
-- ---------------------------------------------------------------------
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<RESIDENT_A_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
select 'residents visible'            as probe, count(*) as n from public.residents;                                     -- EXPECT 1 (their own record)
select 'profiles visible'             as probe, count(*) as n from public.profiles;                                      -- EXPECT 1 (themselves)
select 'other people''s requests'     as probe, count(*) as n from public.document_requests where requested_by <> '<RESIDENT_A_UUID>';   -- EXPECT 0
select 'other people''s concerns'     as probe, count(*) as n from public.concerns where submitted_by <> '<RESIDENT_A_UUID>';             -- EXPECT 0
select 'other people''s appointments' as probe, count(*) as n from public.appointments where booked_by <> '<RESIDENT_A_UUID>';          -- EXPECT 0
select 'other people''s notifications' as probe, count(*) as n from public.notifications where user_id <> '<RESIDENT_A_UUID>';          -- EXPECT 0
select 'other people''s payments'     as probe, count(*) as n from public.payments where resident_id <> public.my_resident_id();           -- EXPECT 0
select 'internal concern notes'       as probe, count(*) as n from public.concern_updates where is_internal;                              -- EXPECT 0
select 'unpublished announcements'    as probe, count(*) as n from public.announcements where status <> 'published';                      -- EXPECT 0
select 'audit log'                    as probe, count(*) as n from public.audit_log;                                                      -- EXPECT 0
select 'report function'              as probe, public.report_summary(date '2026-01-01', current_date);                                   -- EXPECT: ERROR  Not authorized
rollback;

-- 1b. EXPECT: ERROR  "You cannot change your own role or status"
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<RESIDENT_A_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
update public.profiles set role = 'admin' where id = '<RESIDENT_A_UUID>';
rollback;

-- 1c. EXPECT: ERROR  "You can only cancel your own pending requests"  (a resident cannot approve their own request)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<RESIDENT_A_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
update public.document_requests set status = 'approved' where requested_by = '<RESIDENT_A_UUID>' and status in ('submitted', 'under_review');
rollback;

-- 1d. EXPECT: ERROR  row-level security  (a resident cannot record a payment)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<RESIDENT_A_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.payments (resident_id, description, amount, method) values (public.my_resident_id(), 'sneaky', 1, 'cash');
rollback;

-- 1e. EXPECT: ERROR  row-level security  (a resident cannot add resident records)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<RESIDENT_A_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.residents (first_name, last_name, birthdate, sex, civil_status, purok, street_address) values ('X', 'Y', date '1990-01-01', 'male', 'single', 'P', 'Street');
rollback;

-- 1f. EXPECT: ERROR  permission denied  (nobody can write the audit log directly)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<RESIDENT_A_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.audit_log (action, table_name) values ('fake', 'fake');
rollback;

-- 1g. EXPECT: "UPDATE 0" or no rows changed  (a resident cannot touch RESIDENT_B's request)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<RESIDENT_A_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
update public.document_requests set status = 'cancelled' where requested_by = '<RESIDENT_B_UUID>';
rollback;


-- ---------------------------------------------------------------------
-- 2. PENDING (unverified) account: nothing at all
-- ---------------------------------------------------------------------
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<PENDING_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
select 'profiles visible'        as probe, count(*) as n from public.profiles;         -- EXPECT 1 (themselves, so the app can say "waiting")
select 'document types visible'  as probe, count(*) as n from public.document_types;  -- EXPECT 0
select 'announcements visible'   as probe, count(*) as n from public.announcements;   -- EXPECT 0
select 'office hours visible'    as probe, count(*) as n from public.office_hours;    -- EXPECT 0
select 'current role'            as probe, public.current_app_role();                 -- EXPECT NULL
rollback;


-- ---------------------------------------------------------------------
-- 3. OFFICIAL: concerns and aggregates, never resident records
-- ---------------------------------------------------------------------
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<OFFICIAL_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
select 'residents'          as probe, count(*) as n from public.residents;           -- EXPECT 0
select 'households'         as probe, count(*) as n from public.households;          -- EXPECT 0
select 'document requests'  as probe, count(*) as n from public.document_requests;  -- EXPECT 0
select 'payments'           as probe, count(*) as n from public.payments;            -- EXPECT 0
select 'appointments'       as probe, count(*) as n from public.appointments;        -- EXPECT 0
select 'other profiles'     as probe, count(*) as n from public.profiles where id <> '<OFFICIAL_UUID>';   -- EXPECT 0
select 'concerns'           as probe, count(*) as n from public.concerns;            -- EXPECT: all concerns (at least 2)
select 'report sections'    as probe, array_agg(k order by k) from jsonb_object_keys(public.report_summary(date '2026-01-01', current_date)) k;
                                                                                      -- EXPECT: appointments, concerns, from, generated_at, population, requests, role, to  (NO finance, NO activity)
rollback;


-- ---------------------------------------------------------------------
-- 4. TREASURER: money only
-- ---------------------------------------------------------------------
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<TREASURER_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
select 'residents'          as probe, count(*) as n from public.residents;           -- EXPECT 0
select 'document requests'  as probe, count(*) as n from public.document_requests;  -- EXPECT 0
select 'concerns'           as probe, count(*) as n from public.concerns;            -- EXPECT 0
select 'payments'           as probe, count(*) as n from public.payments;            -- EXPECT: all payments
select 'name search'        as probe, * from public.search_residents_basic('a');      -- EXPECT: only id, full_name, purok columns (no birthdates, no addresses)
select 'report sections'    as probe, array_agg(k order by k) from jsonb_object_keys(public.report_summary(date '2026-01-01', current_date)) k;
                                                                                      -- EXPECT: finance, from, generated_at, role, to  (NO population, NO requests)
rollback;

-- 4b. EXPECT: ERROR  "Treasurers may only change service fees"
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<TREASURER_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
update public.document_types set name = 'renamed';
rollback;

-- 4c. EXPECT: ERROR  permission denied  (payments are never deleted)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<TREASURER_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
delete from public.payments;
rollback;


-- ---------------------------------------------------------------------
-- 5. SECRETARY: front desk, no money records
-- ---------------------------------------------------------------------
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<SECRETARY_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
select 'residents'         as probe, count(*) as n from public.residents;            -- EXPECT: all residents
select 'payments'          as probe, count(*) as n from public.payments;             -- EXPECT 0 (secretaries cannot read payment records)
select 'staff profiles'    as probe, count(*) as n from public.profiles where role <> 'resident' and id <> '<SECRETARY_UUID>';   -- EXPECT 0
select 'audit log'         as probe, count(*) as n from public.audit_log;            -- EXPECT 0
select 'payment status'    as probe, * from public.request_payment_status('<ANY_REQUEST_UUID>');   -- EXPECT: one row (fee_amount, is_paid, payment_reference, paid_at)
rollback;

-- 5b. EXPECT: ERROR  row-level security  (a secretary cannot record payments)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<SECRETARY_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.payments (resident_id, description, amount, method) values ('<ANY_RESIDENT_UUID>', 'sneaky', 1, 'cash');
rollback;

-- 5c. EXPECT: ERROR  "Secretaries may only change the status of resident accounts"  (no promoting anyone)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<SECRETARY_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
update public.profiles set role = 'admin' where id = '<RESIDENT_A_UUID>';
rollback;

-- 5d. EXPECT: ERROR  "A recorded payment is required before this document can be released"
--     (needs an APPROVED request with a fee and no recorded payment)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<SECRETARY_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
update public.document_requests set status = 'released' where id = '<APPROVED_UNPAID_REQUEST_UUID>';
rollback;


-- ---------------------------------------------------------------------
-- 6. ADMINISTRATOR
-- ---------------------------------------------------------------------
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<ADMIN_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
select 'audit log'       as probe, count(*) as n from public.audit_log;              -- EXPECT: more than 0
select 'all profiles'    as probe, count(*) as n from public.profiles;               -- EXPECT: every account
select 'report sections' as probe, array_agg(k order by k) from jsonb_object_keys(public.report_summary(date '2026-01-01', current_date)) k;
                                                                                      -- EXPECT: activity, appointments, concerns, finance, from, generated_at, population, requests, role, to
rollback;

-- 6b. EXPECT: ERROR  "Administrators cannot change their own role or status"  (prevents locking yourself out)
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<ADMIN_UUID>', 'role', 'authenticated')::text, true);
set local role authenticated;
update public.profiles set role = 'resident' where id = '<ADMIN_UUID>';
rollback;
