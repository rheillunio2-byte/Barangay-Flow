-- =====================================================================
-- Barangay-Flow | 0006_payments.sql
-- Run AFTER 0001-0005. Payment recording improvements:
--  * official receipt (OR) number, copied by the treasurer from the
--    accountable form they issue. The app does NOT issue official receipts.
--  * service name stored on each payment (for summaries; the treasurer
--    cannot read document requests)
--  * a payment recorded for a request must cover the request's fee
--  * secretaries can see whether a request is paid (without reading payments)
--  * audit events for exporting and printing payment records
-- Existing data is preserved. Nothing is dropped.
-- =====================================================================

alter table public.payments add column service_name text;
alter table public.payments add column or_number text
  check (or_number is null or char_length(or_number) between 1 and 40);

-- An official receipt number must never repeat, even when that record was later voided.
create unique index payments_or_number_unique on public.payments (or_number) where or_number is not null;

-- ---------- Insert rules (replaces the 0002 version) ----------
create or replace function public.prepare_payment_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_res uuid; v_status public.request_status; v_fee numeric(10,2); v_service text; v_name text;
begin
  if new.request_id is not null then
    select r.resident_id, r.status, r.fee_amount, dt.name
      into v_res, v_status, v_fee, v_service
      from public.document_requests r
      join public.document_types dt on dt.id = r.document_type_id
     where r.id = new.request_id;
    if v_res is null then raise exception 'Request not found'; end if;
    if v_status in ('rejected', 'cancelled') then
      raise exception 'Payments cannot be recorded for a % request', v_status;
    end if;
    if new.amount < v_fee then
      raise exception 'The amount is less than the fee for this request (%)', v_fee;
    end if;
    new.resident_id := v_res;
    new.service_name := v_service;
  else
    new.service_name := null;
  end if;

  select trim(first_name || ' ' || last_name) into v_name from public.residents where id = new.resident_id;
  if v_name is null then raise exception 'Resident not found'; end if;
  new.payer_name := v_name;
  new.or_number := nullif(trim(new.or_number), '');
  new.transaction_ref := nullif(trim(new.transaction_ref), '');
  new.status := 'recorded';
  new.voided_at := null; new.voided_by := null; new.void_reason := null;
  new.recorded_by := coalesce(auth.uid(), new.recorded_by);
  return new;
end $$;

-- ---------- Void-only rule (replaces the 0002 version; the new columns are also frozen) ----------
create or replace function public.guard_payment_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role public.app_role := public.current_app_role();
begin
  if auth.uid() is null then return new; end if;
  if v_role is null or v_role not in ('treasurer', 'admin') then raise exception 'Not authorized'; end if;
  if old.status <> 'recorded' or new.status <> 'voided' then
    raise exception 'Recorded payments can only be voided';
  end if;
  if (new.id, new.reference_no, new.request_id, new.resident_id, new.payer_name, new.description,
      new.amount, new.method, new.transaction_ref, new.paid_at, new.recorded_by, new.service_name, new.or_number)
     is distinct from
     (old.id, old.reference_no, old.request_id, old.resident_id, old.payer_name, old.description,
      old.amount, old.method, old.transaction_ref, old.paid_at, old.recorded_by, old.service_name, old.or_number) then
    raise exception 'Payment details cannot be edited. Void the record and enter a new one.';
  end if;
  if coalesce(trim(new.void_reason), '') = '' then
    raise exception 'A reason is required to void a payment';
  end if;
  new.voided_by := auth.uid();
  new.voided_at := now();
  return new;
end $$;

-- ---------- Audit events from the browser (replaces the 0005 version) ----------
create or replace function public.log_client_event(p_action text, p_count integer default 1, p_record uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_action in ('resident.export', 'resident.import', 'document.print') then
    if not public.has_any_role(array['admin', 'secretary']) then raise exception 'Not authorized'; end if;
  elsif p_action in ('payment.export', 'payment.print') then
    if not public.has_any_role(array['admin', 'treasurer']) then raise exception 'Not authorized'; end if;
  else
    raise exception 'Unknown action';
  end if;
  perform public.write_audit(p_action, 'client', p_record,
    jsonb_build_object('count', greatest(least(coalesce(p_count, 1), 100000), 0)));
end $$;

-- ---------- Is this request paid? (for the secretary's release decision) ----------
create function public.request_payment_status(p_request_id uuid)
returns table (fee_amount numeric, is_paid boolean, payment_reference text, paid_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_any_role(array['admin', 'secretary', 'treasurer']) then
    raise exception 'Not authorized';
  end if;
  return query
    select r.fee_amount,
           exists (select 1 from public.payments p where p.request_id = r.id and p.status = 'recorded'),
           (select p.reference_no from public.payments p where p.request_id = r.id and p.status = 'recorded' limit 1),
           (select p.paid_at from public.payments p where p.request_id = r.id and p.status = 'recorded' limit 1)
      from public.document_requests r
     where r.id = p_request_id;
end $$;

revoke execute on function public.request_payment_status(uuid) from public, anon;
grant  execute on function public.request_payment_status(uuid) to authenticated;
