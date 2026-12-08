-- =====================================================================
-- Barangay-Flow | 0002_security_rls.sql
-- Role helpers, guard triggers, audit/notifications, RLS policies, RPCs.
--
-- Security model in one paragraph:
--  * Every table has Row Level Security. No policy = no access.
--  * Role and account status live in public.profiles and can only be
--    changed by an administrator (or by the SQL Editor / service role).
--  * Guard triggers enforce business rules that RLS cannot express
--    (allowed status changes, immutable fields, payment before release).
--  * Only accounts with status = 'active' have any staff or resident
--    access. Pending and suspended accounts get nothing.
-- =====================================================================

-- ---------- Role helpers ----------
-- Returns the caller's role, or NULL if not signed in or not active.
create function public.current_app_role() returns public.app_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and status = 'active'
$$;

create function public.has_any_role(roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role()::text = any(roles), false)
$$;

-- The resident record linked to the signed-in account (if verified).
create function public.my_resident_id() returns uuid
language sql stable security definer set search_path = public as $$
  select r.id from public.residents r where r.profile_id = auth.uid()
$$;

-- ---------- Internal helpers (called only by triggers) ----------
create function public.notify_user(p_user uuid, p_title text, p_body text, p_view text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, title, body, link_view)
  values (p_user, p_title, p_body, p_view)
$$;

create function public.write_audit(p_action text, p_table text, p_record uuid, p_details jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, table_name, record_id, details)
  values (auth.uid(), p_action, p_table, p_record, coalesce(p_details, '{}'::jsonb))
$$;

-- ---------- Sign-up: create a profile. Role/status are NEVER taken from user input ----------
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email,
          left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.sync_profile_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;

create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.sync_profile_email();

-- =====================================================================
-- GUARD TRIGGERS
-- auth.uid() is NULL when running in the SQL Editor or with the service
-- role. Guards let those through, so you can bootstrap the first admin.
-- =====================================================================

-- profiles: nobody can promote themselves
create function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role public.app_role := public.current_app_role();
begin
  if auth.uid() is null then return new; end if;
  if new.id <> old.id or new.email <> old.email then
    raise exception 'Account id and email cannot be changed here';
  end if;

  if v_role = 'admin' then
    if old.id = auth.uid() and (new.role <> old.role or new.status <> old.status) then
      raise exception 'Administrators cannot change their own role or status';
    end if;
  elsif v_role = 'secretary' and old.id <> auth.uid() then
    if old.role <> 'resident' or new.role <> old.role
       or new.full_name <> old.full_name or new.phone is distinct from old.phone then
      raise exception 'Secretaries may only change the status of resident accounts';
    end if;
  else
    if new.role <> old.role or new.status <> old.status then
      raise exception 'You cannot change your own role or status';
    end if;
  end if;
  return new;
end $$;
create trigger trg_profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

create function public.after_profile_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role <> old.role or new.status <> old.status then
    perform public.write_audit('account.changed', 'profiles', new.id,
      jsonb_build_object('role_from', old.role, 'role_to', new.role,
                         'status_from', old.status, 'status_to', new.status));
  end if;
  if new.status = 'active' and old.status = 'pending' then
    perform public.notify_user(new.id, 'Account verified',
      'Your account is active. You can now use barangay services.', 'overview');
  end if;
  return null;
end $$;
create trigger trg_profiles_after after update on public.profiles
  for each row execute function public.after_profile_change();

-- document_types: treasurers may change fees only
create function public.guard_document_type_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role public.app_role := public.current_app_role();
begin
  if auth.uid() is null or v_role in ('admin','secretary') then return new; end if;
  if v_role = 'treasurer' then
    if (new.code, new.name, new.description, new.processing_days, new.template_body, new.is_active)
       is distinct from
       (old.code, old.name, old.description, old.processing_days, old.template_body, old.is_active) then
      raise exception 'Treasurers may only change service fees';
    end if;
    return new;
  end if;
  raise exception 'Not allowed';
end $$;
create trigger trg_document_types_guard before update on public.document_types
  for each row execute function public.guard_document_type_update();

-- document_requests: fix server-controlled fields on insert
create function public.prepare_request_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_fee numeric(10,2); v_active boolean;
begin
  select fee, is_active into v_fee, v_active from public.document_types where id = new.document_type_id;
  if v_active is distinct from true then
    raise exception 'This document type is not available';
  end if;
  new.fee_amount := v_fee;
  new.status := 'submitted';
  new.staff_remarks := null;
  new.reviewed_by := null; new.reviewed_at := null; new.released_at := null;
  return new;
end $$;
create trigger trg_requests_prepare before insert on public.document_requests
  for each row execute function public.prepare_request_insert();

-- document_requests: allowed status changes
create function public.guard_request_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role public.app_role := public.current_app_role();
begin
  if auth.uid() is null then return new; end if;

  if new.id <> old.id or new.reference_no <> old.reference_no
     or new.resident_id <> old.resident_id or new.requested_by <> old.requested_by
     or new.document_type_id <> old.document_type_id or new.purpose <> old.purpose
     or new.pickup_preference <> old.pickup_preference or new.fee_amount <> old.fee_amount then
    raise exception 'Submitted request details cannot be edited';
  end if;

  if v_role = 'resident' then
    if old.requested_by <> auth.uid() or old.status not in ('submitted','under_review')
       or new.status <> 'cancelled'
       or new.staff_remarks is distinct from old.staff_remarks
       or new.reviewed_by is distinct from old.reviewed_by
       or new.released_at is distinct from old.released_at then
      raise exception 'You can only cancel your own pending requests';
    end if;
    return new;
  end if;

  if v_role is null or v_role not in ('admin','secretary') then
    raise exception 'Not allowed';
  end if;

  if new.status <> old.status then
    if not ((old.status = 'submitted'    and new.status in ('under_review','approved','rejected','cancelled'))
         or (old.status = 'under_review' and new.status in ('approved','rejected','cancelled'))
         or (old.status = 'approved'     and new.status = 'released')) then
      raise exception 'Invalid status change: % to %', old.status, new.status;
    end if;
    if new.status = 'rejected' and coalesce(trim(new.staff_remarks), '') = '' then
      raise exception 'A remark is required when rejecting a request';
    end if;
    if new.status = 'released' then
      if new.fee_amount > 0 and not exists (
           select 1 from public.payments p where p.request_id = new.id and p.status = 'recorded') then
        raise exception 'A recorded payment is required before this document can be released';
      end if;
      new.released_at := now();
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end $$;
create trigger trg_requests_guard before update on public.document_requests
  for each row execute function public.guard_request_update();

-- document_requests: history, notification, audit
create function public.after_request_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if tg_op = 'INSERT' then
    insert into public.request_status_history (request_id, from_status, to_status, changed_by)
    values (new.id, null, new.status, auth.uid());
    perform public.write_audit('request.submitted', 'document_requests', new.id,
                               jsonb_build_object('status', new.status));
  elsif new.status <> old.status then
    insert into public.request_status_history (request_id, from_status, to_status, changed_by, remarks)
    values (new.id, old.status, new.status, auth.uid(), new.staff_remarks);
    perform public.write_audit('request.status', 'document_requests', new.id,
      jsonb_build_object('from', old.status, 'to', new.status));
    if auth.uid() is distinct from new.requested_by then
      select name into v_name from public.document_types where id = new.document_type_id;
      perform public.notify_user(new.requested_by, 'Request update: ' || v_name,
        'Request ' || new.reference_no || ' is now ' || replace(new.status::text, '_', ' ') || '.',
        'requests');
    end if;
  end if;
  return null;
end $$;
create trigger trg_requests_after after insert or update on public.document_requests
  for each row execute function public.after_request_change();

-- concerns: staff may change workflow fields only
create function public.guard_concern_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role public.app_role := public.current_app_role();
begin
  if auth.uid() is null then return new; end if;
  if v_role is null or v_role not in ('admin','secretary','official') then
    raise exception 'Not allowed';
  end if;
  if new.id <> old.id or new.reference_no <> old.reference_no or new.submitted_by <> old.submitted_by
     or new.category <> old.category or new.location <> old.location
     or new.description <> old.description then
    raise exception 'The resident''s report cannot be edited';
  end if;
  if new.assigned_to is not null and new.assigned_to is distinct from old.assigned_to then
    if not exists (select 1 from public.profiles p where p.id = new.assigned_to
                   and p.status = 'active' and p.role in ('admin','secretary','official')) then
      raise exception 'Concerns can only be assigned to active barangay staff';
    end if;
  end if;
  if new.status = 'resolved' and old.status <> 'resolved' then
    if coalesce(trim(new.resolution_notes), '') = '' then
      raise exception 'Resolution notes are required to mark a concern as resolved';
    end if;
    new.resolved_at := now();
  elsif new.status <> 'resolved' then
    new.resolved_at := null;
  end if;
  return new;
end $$;
create trigger trg_concerns_guard before update on public.concerns
  for each row execute function public.guard_concern_update();

create function public.prepare_concern_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.status := 'submitted';
  new.assigned_to := null; new.resolution_notes := null; new.resolved_at := null;
  return new;
end $$;
create trigger trg_concerns_prepare before insert on public.concerns
  for each row execute function public.prepare_concern_insert();

create function public.after_concern_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('concern.submitted', 'concerns', new.id, '{}'::jsonb);
  elsif new.status <> old.status or new.assigned_to is distinct from old.assigned_to then
    perform public.write_audit('concern.updated', 'concerns', new.id,
      jsonb_build_object('status_from', old.status, 'status_to', new.status));
    if new.status <> old.status then
      perform public.notify_user(new.submitted_by, 'Concern update',
        'Your concern ' || new.reference_no || ' is now ' || replace(new.status::text, '_', ' ') || '.',
        'concerns');
    end if;
  end if;
  return null;
end $$;
create trigger trg_concerns_after after insert or update on public.concerns
  for each row execute function public.after_concern_change();

create function public.after_concern_note() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_ref text;
begin
  if new.is_internal then return null; end if;
  select submitted_by, reference_no into v_owner, v_ref from public.concerns where id = new.concern_id;
  if v_owner is distinct from new.author_id then
    perform public.notify_user(v_owner, 'New response on your concern',
      'The barangay added a note to concern ' || v_ref || '.', 'concerns');
  end if;
  return null;
end $$;
create trigger trg_concern_notes_after after insert on public.concern_updates
  for each row execute function public.after_concern_note();

-- residents: audit only (ids, no personal data)
create function public.after_resident_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.write_audit('resident.' || lower(tg_op), 'residents',
    case when tg_op = 'DELETE' then old.id else new.id end, '{}'::jsonb);
  return null;
end $$;
create trigger trg_residents_after after insert or update or delete on public.residents
  for each row execute function public.after_resident_change();

-- payments: server-controlled fields, and records can only be voided, never edited
create function public.prepare_payment_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_res uuid; v_status public.request_status; v_name text;
begin
  if new.request_id is not null then
    select resident_id, status into v_res, v_status
      from public.document_requests where id = new.request_id;
    if v_res is null then raise exception 'Request not found'; end if;
    if v_status in ('rejected','cancelled') then
      raise exception 'Payments cannot be recorded for a % request', v_status;
    end if;
    new.resident_id := v_res;
  end if;
  select trim(first_name || ' ' || last_name) into v_name from public.residents where id = new.resident_id;
  if v_name is null then raise exception 'Resident not found'; end if;
  new.payer_name := v_name;
  new.status := 'recorded';
  new.voided_at := null; new.voided_by := null; new.void_reason := null;
  new.recorded_by := coalesce(auth.uid(), new.recorded_by);
  return new;
end $$;
create trigger trg_payments_prepare before insert on public.payments
  for each row execute function public.prepare_payment_insert();

create function public.guard_payment_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role public.app_role := public.current_app_role();
begin
  if auth.uid() is null then return new; end if;
  if v_role is null or v_role not in ('treasurer','admin') then raise exception 'Not allowed'; end if;
  if old.status <> 'recorded' or new.status <> 'voided' then
    raise exception 'Recorded payments can only be voided';
  end if;
  if (new.id, new.reference_no, new.request_id, new.resident_id, new.payer_name, new.description,
      new.amount, new.method, new.transaction_ref, new.paid_at, new.recorded_by)
     is distinct from
     (old.id, old.reference_no, old.request_id, old.resident_id, old.payer_name, old.description,
      old.amount, old.method, old.transaction_ref, old.paid_at, old.recorded_by) then
    raise exception 'Payment details cannot be edited. Void the record and enter a new one.';
  end if;
  if coalesce(trim(new.void_reason), '') = '' then
    raise exception 'A reason is required to void a payment';
  end if;
  new.voided_by := auth.uid();
  new.voided_at := now();
  return new;
end $$;
create trigger trg_payments_guard before update on public.payments
  for each row execute function public.guard_payment_update();

create function public.after_payment_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.write_audit(case when tg_op = 'INSERT' then 'payment.recorded' else 'payment.voided' end,
                             'payments', new.id, jsonb_build_object('amount', new.amount));
  return null;
end $$;
create trigger trg_payments_after after insert or update on public.payments
  for each row execute function public.after_payment_change();

-- =====================================================================
-- RPC FUNCTIONS (callable from the browser by signed-in users)
-- =====================================================================

-- Secretary/admin links a self-registered account to a resident record and activates it.
create function public.verify_resident_account(p_profile_id uuid, p_resident_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_any_role(array['admin','secretary']) then
    raise exception 'Not authorized';
  end if;
  if not exists (select 1 from public.profiles
                 where id = p_profile_id and role = 'resident' and status = 'pending') then
    raise exception 'This account is not a resident account awaiting verification';
  end if;
  update public.residents set profile_id = p_profile_id
   where id = p_resident_id and profile_id is null;
  if not found then
    raise exception 'Resident record not found or already linked to an account';
  end if;
  update public.profiles set status = 'active' where id = p_profile_id;
end $$;

-- Name search for treasurers/secretaries without exposing full resident records.
create function public.search_residents_basic(p_query text)
returns table (id uuid, full_name text, purok text)
language plpgsql stable security definer set search_path = public as $$
declare q text := replace(replace(replace(trim(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_');
begin
  if not public.has_any_role(array['admin','secretary','treasurer']) then
    raise exception 'Not authorized';
  end if;
  if char_length(q) < 2 then return; end if;
  return query
    select r.id, trim(r.first_name || ' ' || r.last_name), r.purok
      from public.residents r
     where r.status = 'active' and (r.first_name || ' ' || r.last_name) ilike '%' || q || '%'
     order by r.last_name, r.first_name
     limit 15;
end $$;

-- Treasurer looks up a request by reference number to record its payment.
create function public.find_request_for_payment(p_reference text)
returns table (id uuid, reference_no text, payer_name text, document_name text,
               fee_amount numeric, status public.request_status, already_paid boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_any_role(array['admin','treasurer']) then
    raise exception 'Not authorized';
  end if;
  return query
    select r.id, r.reference_no, trim(res.first_name || ' ' || res.last_name), dt.name,
           r.fee_amount, r.status,
           exists (select 1 from public.payments p where p.request_id = r.id and p.status = 'recorded')
      from public.document_requests r
      join public.residents res on res.id = r.resident_id
      join public.document_types dt on dt.id = r.document_type_id
     where upper(r.reference_no) = upper(trim(p_reference));
end $$;

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
alter table public.profiles                enable row level security;
alter table public.households              enable row level security;
alter table public.residents               enable row level security;
alter table public.document_types          enable row level security;
alter table public.document_requests       enable row level security;
alter table public.request_status_history  enable row level security;
alter table public.concerns                enable row level security;
alter table public.concern_updates         enable row level security;
alter table public.attachments             enable row level security;
alter table public.announcements           enable row level security;
alter table public.payments                enable row level security;
alter table public.notifications           enable row level security;
alter table public.audit_log               enable row level security;

-- ---------- profiles ----------
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or public.has_any_role(array['admin'])
  or (public.has_any_role(array['secretary']) and role = 'resident')
);
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_update_staff on public.profiles for update to authenticated
  using (public.has_any_role(array['admin'])
         or (public.has_any_role(array['secretary']) and role = 'resident'))
  with check (public.has_any_role(array['admin'])
         or (public.has_any_role(array['secretary']) and role = 'resident'));

-- ---------- households ----------
create policy households_select on public.households for select to authenticated using (
  public.has_any_role(array['admin','secretary'])
  or id = (select household_id from public.residents where profile_id = auth.uid())
);
create policy households_insert on public.households for insert to authenticated
  with check (public.has_any_role(array['admin','secretary']));
create policy households_update on public.households for update to authenticated
  using (public.has_any_role(array['admin','secretary']))
  with check (public.has_any_role(array['admin','secretary']));
create policy households_delete on public.households for delete to authenticated
  using (public.has_any_role(array['admin']));

-- ---------- residents ----------
-- Officials and treasurers get NO direct access (data minimisation).
create policy residents_select on public.residents for select to authenticated using (
  public.has_any_role(array['admin','secretary'])
  or (profile_id = auth.uid() and public.current_app_role() = 'resident')
);
create policy residents_insert on public.residents for insert to authenticated
  with check (public.has_any_role(array['admin','secretary']));
create policy residents_update on public.residents for update to authenticated
  using (public.has_any_role(array['admin','secretary']))
  with check (public.has_any_role(array['admin','secretary']));
create policy residents_delete on public.residents for delete to authenticated
  using (public.has_any_role(array['admin']));

-- ---------- document_types ----------
create policy document_types_select on public.document_types for select to authenticated using (
  public.current_app_role() is not null
  and (is_active or public.has_any_role(array['admin','secretary','treasurer']))
);
create policy document_types_insert on public.document_types for insert to authenticated
  with check (public.has_any_role(array['admin','secretary']));
create policy document_types_update on public.document_types for update to authenticated
  using (public.has_any_role(array['admin','secretary','treasurer']))
  with check (public.has_any_role(array['admin','secretary','treasurer']));
create policy document_types_delete on public.document_types for delete to authenticated
  using (public.has_any_role(array['admin']));

-- ---------- document_requests ----------
create policy requests_select on public.document_requests for select to authenticated using (
  public.has_any_role(array['admin','secretary'])
  or (public.current_app_role() = 'resident' and requested_by = auth.uid())
);
create policy requests_insert on public.document_requests for insert to authenticated with check (
  requested_by = auth.uid()
  and (public.has_any_role(array['admin','secretary'])
       or (public.current_app_role() = 'resident' and resident_id = public.my_resident_id()))
);
create policy requests_update on public.document_requests for update to authenticated
  using (public.has_any_role(array['admin','secretary'])
         or (public.current_app_role() = 'resident' and requested_by = auth.uid()))
  with check (public.has_any_role(array['admin','secretary'])
         or (public.current_app_role() = 'resident' and requested_by = auth.uid()));

-- ---------- request_status_history (read-only; written by trigger) ----------
create policy request_history_select on public.request_status_history for select to authenticated
  using (exists (select 1 from public.document_requests r where r.id = request_id));

-- ---------- concerns (confidential: owner + admin/secretary/official only) ----------
create policy concerns_select on public.concerns for select to authenticated using (
  public.has_any_role(array['admin','secretary','official'])
  or (public.current_app_role() = 'resident' and submitted_by = auth.uid())
);
create policy concerns_insert on public.concerns for insert to authenticated with check (
  public.current_app_role() = 'resident' and submitted_by = auth.uid()
);
create policy concerns_update on public.concerns for update to authenticated
  using (public.has_any_role(array['admin','secretary','official']))
  with check (public.has_any_role(array['admin','secretary','official']));

create policy concern_updates_select on public.concern_updates for select to authenticated using (
  public.has_any_role(array['admin','secretary','official'])
  or (not is_internal and exists (
        select 1 from public.concerns c where c.id = concern_id and c.submitted_by = auth.uid()))
);
create policy concern_updates_insert on public.concern_updates for insert to authenticated with check (
  author_id = auth.uid()
  and (public.has_any_role(array['admin','secretary','official'])
       or (public.current_app_role() = 'resident' and not is_internal and exists (
             select 1 from public.concerns c
              where c.id = concern_id and c.submitted_by = auth.uid()
                and c.status not in ('resolved','dismissed'))))
);

-- ---------- attachments ----------
create policy attachments_select on public.attachments for select to authenticated using (
  uploaded_by = auth.uid()
  or (concern_id is not null and public.has_any_role(array['admin','secretary','official']))
  or (request_id is not null and public.has_any_role(array['admin','secretary']))
);
create policy attachments_insert on public.attachments for insert to authenticated with check (
  uploaded_by = auth.uid()
  and public.current_app_role() = 'resident'
  and storage_path like auth.uid()::text || '/%'
  and (
    (concern_id is not null and exists (
       select 1 from public.concerns c where c.id = concern_id and c.submitted_by = auth.uid()))
    or (request_id is not null and exists (
       select 1 from public.document_requests r where r.id = request_id and r.requested_by = auth.uid()))
  )
);

-- ---------- announcements ----------
create policy announcements_select on public.announcements for select to authenticated using (
  public.has_any_role(array['admin','secretary','official'])
  or (public.current_app_role() is not null
      and status = 'published'
      and (publish_at is null or publish_at <= now())
      and (expires_at is null or expires_at > now()))
);
create policy announcements_insert on public.announcements for insert to authenticated
  with check (public.has_any_role(array['admin','secretary']) and created_by = auth.uid());
create policy announcements_update on public.announcements for update to authenticated
  using (public.has_any_role(array['admin','secretary']))
  with check (public.has_any_role(array['admin','secretary']));
create policy announcements_delete on public.announcements for delete to authenticated
  using (public.has_any_role(array['admin']));

-- ---------- payments (no DELETE policy: records are voided, never deleted) ----------
create policy payments_select on public.payments for select to authenticated using (
  public.has_any_role(array['admin','treasurer'])
  or (public.current_app_role() = 'resident' and resident_id = public.my_resident_id())
);
create policy payments_insert on public.payments for insert to authenticated
  with check (public.has_any_role(array['admin','treasurer']) and recorded_by = auth.uid());
create policy payments_update on public.payments for update to authenticated
  using (public.has_any_role(array['admin','treasurer']))
  with check (public.has_any_role(array['admin','treasurer']));

-- ---------- notifications ----------
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- audit_log (admin read-only) ----------
create policy audit_select on public.audit_log for select to authenticated
  using (public.has_any_role(array['admin']));
