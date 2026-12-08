-- =====================================================================
-- Barangay-Flow | 0004_storage_seed_grants.sql
-- Private file storage, starter configuration, privilege hardening.
-- =====================================================================

-- ---------- Private storage bucket for resident uploads ----------
-- Not public. Files are served only through short-lived signed URLs.
-- Path convention: <user id>/<random id>-<file name>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('private-uploads', 'private-uploads', false, 5242880,
        array['image/jpeg','image/png','application/pdf'])
on conflict (id) do nothing;

-- Upload only into your own folder, and only as an active resident.
create policy uploads_insert_own_folder on storage.objects for insert to authenticated
  with check (bucket_id = 'private-uploads'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.current_app_role() = 'resident');

-- Read your own files, or any file whose attachment row you are allowed to see
-- (this reuses the RLS rules of public.attachments).
create policy uploads_select on storage.objects for select to authenticated
  using (bucket_id = 'private-uploads'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or exists (select 1 from public.attachments a where a.storage_path = name)));

-- Clean up your own upload only if it was never attached to a record.
create policy uploads_delete_orphan on storage.objects for delete to authenticated
  using (bucket_id = 'private-uploads'
         and (storage.foldername(name))[1] = auth.uid()::text
         and not exists (select 1 from public.attachments a where a.storage_path = name));

-- ---------- Starter configuration (all editable in the app later) ----------
-- Fees below are the SAMPLE fees already shown in the original prototype.
-- Replace them with your barangay's approved fees before real use.
-- Template wording is generic sample text. Have your barangay review it.
insert into public.document_types (code, name, description, fee, processing_days, template_body) values
('barangay_clearance', 'Barangay Clearance',
 'For employment, local transactions, and other official requirements.', 50, 2,
 'TO WHOM IT MAY CONCERN:' || E'\n\n' ||
 'This is to certify that {{full_name}}, of legal age, a resident of {{address}}, is known to this office and has no pending record on file as of the date of issuance.' || E'\n\n' ||
 'This clearance is issued upon request for the purpose of: {{purpose}}.' || E'\n\n' ||
 'Issued on {{date_issued}} at {{barangay_name}}. Reference No. {{reference_no}}.'),
('certificate_of_residency', 'Certificate of Residency',
 'Proof of current residence within the barangay.', 30, 2,
 'TO WHOM IT MAY CONCERN:' || E'\n\n' ||
 'This is to certify that {{full_name}} is a resident of {{address}}.' || E'\n\n' ||
 'This certification is issued upon request for the purpose of: {{purpose}}.' || E'\n\n' ||
 'Issued on {{date_issued}} at {{barangay_name}}. Reference No. {{reference_no}}.'),
('certificate_of_indigency', 'Certificate of Indigency',
 'Certification for qualified residents seeking assistance. Subject to review.', 0, 3,
 'TO WHOM IT MAY CONCERN:' || E'\n\n' ||
 'This is to certify that {{full_name}}, a resident of {{address}}, has been assessed by this office as belonging to a household in need of assistance.' || E'\n\n' ||
 'This certification is issued upon request for the purpose of: {{purpose}}.' || E'\n\n' ||
 'Issued on {{date_issued}} at {{barangay_name}}. Reference No. {{reference_no}}.'),
('business_clearance', 'Barangay Business Clearance',
 'Clearance for operating a business within the barangay.', 100, 3,
 'TO WHOM IT MAY CONCERN:' || E'\n\n' ||
 'This is to certify that the business owned by {{full_name}}, located at {{address}}, has been cleared by this barangay for the purpose of: {{purpose}}.' || E'\n\n' ||
 'Issued on {{date_issued}} at {{barangay_name}}. Reference No. {{reference_no}}.'),
('barangay_certificate', 'Barangay Certificate',
 'General-purpose certification for local documentation.', 30, 2,
 'TO WHOM IT MAY CONCERN:' || E'\n\n' ||
 'This is to certify that {{full_name}} of {{address}} is known to this office.' || E'\n\n' ||
 'This certification is issued upon request for the purpose of: {{purpose}}.' || E'\n\n' ||
 'Issued on {{date_issued}} at {{barangay_name}}. Reference No. {{reference_no}}.');

insert into public.appointment_services (name) values
 ('Document release / pickup'),
 ('Barangay clearance inquiry'),
 ('Community concern consultation'),
 ('Meeting with barangay personnel');

-- Monday to Friday 8:00-17:00 with a 12:00-13:00 break (matches the prototype). Weekends closed.
insert into public.office_hours (weekday, is_open)
select d, d between 1 and 5 from generate_series(0, 6) as d;

insert into public.appointment_settings default values;

-- ---------- Privilege hardening ----------
-- Signed-out visitors get nothing. Signed-in users get only what RLS allows.
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- Functions the browser is allowed to call (RLS helpers + RPCs).
grant execute on function public.current_app_role()                to authenticated;
grant execute on function public.has_any_role(text[])              to authenticated;
grant execute on function public.my_resident_id()                  to authenticated;
grant execute on function public.verify_resident_account(uuid, uuid) to authenticated;
grant execute on function public.search_residents_basic(text)      to authenticated;
grant execute on function public.find_request_for_payment(text)    to authenticated;
grant execute on function public.get_available_slots(date)         to authenticated;

-- Append-only tables: written by triggers only.
revoke insert, update, delete on public.audit_log, public.request_status_history from authenticated;
-- Notifications: the owner may only mark them read.
revoke update on public.notifications from authenticated;
grant  update (is_read) on public.notifications to authenticated;
revoke insert, delete on public.notifications from authenticated;
-- Payments are never deleted.
revoke delete on public.payments from authenticated;
