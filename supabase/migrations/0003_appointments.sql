-- =====================================================================
-- Barangay-Flow | 0003_appointments.sql
-- Real booking: office hours, availability, conflict prevention,
-- status workflow. All rules run in the database, so they cannot be
-- bypassed by editing the web page.
-- Times are interpreted in the Philippines (Asia/Manila).
-- =====================================================================

-- ---------- Validation on booking ----------
create function public.validate_appointment_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  s        public.appointment_settings;
  h        public.office_hours;
  v_start  timestamptz;
  v_end    time;
  v_taken  integer;
  v_active integer;
  v_now_pht timestamp := now() at time zone 'Asia/Manila';
begin
  select * into s from public.appointment_settings;
  if not found then raise exception 'Appointment settings are not configured'; end if;

  if not exists (select 1 from public.appointment_services
                 where id = new.service_id and is_active) then
    raise exception 'This service is not available for booking';
  end if;

  -- Server-controlled fields
  new.status := 'pending';
  new.staff_remarks := null;
  new.handled_by := null;
  new.end_time := new.start_time + make_interval(mins => s.slot_minutes);
  v_end := new.end_time;

  -- Start time must sit on a slot boundary
  if (extract(hour from new.start_time)::int * 60 + extract(minute from new.start_time)::int)
       % s.slot_minutes <> 0 then
    raise exception 'Please choose one of the available time slots';
  end if;

  select * into h from public.office_hours where weekday = extract(dow from new.appointment_date)::smallint;
  if not found or not h.is_open then
    raise exception 'The barangay office is closed on that day';
  end if;
  if exists (select 1 from public.office_closures where closure_date = new.appointment_date) then
    raise exception 'The barangay office is closed on that date';
  end if;
  if new.start_time < h.open_time or v_end > h.close_time or v_end <= new.start_time then
    raise exception 'That time is outside office hours';
  end if;
  if h.break_start is not null and new.start_time < h.break_end and v_end > h.break_start then
    raise exception 'That time falls within the office break';
  end if;

  v_start := (new.appointment_date + new.start_time) at time zone 'Asia/Manila';
  if v_start < now() + make_interval(hours => s.min_notice_hours) then
    raise exception 'Appointments must be booked at least % hour(s) ahead', s.min_notice_hours;
  end if;
  if new.appointment_date > v_now_pht::date + s.max_advance_days then
    raise exception 'Appointments can only be booked up to % days ahead', s.max_advance_days;
  end if;

  -- Serialise bookings for the same day, then count overlaps (prevents double-booking races)
  perform pg_advisory_xact_lock(hashtext('appointments:' || new.appointment_date::text));

  select count(*) into v_taken from public.appointments a
   where a.appointment_date = new.appointment_date
     and a.status in ('pending','confirmed')
     and a.start_time < v_end and a.end_time > new.start_time;
  if v_taken >= s.max_per_slot then
    raise exception 'That time slot is already full. Please choose another.';
  end if;

  select count(*) into v_active from public.appointments a
   where a.booked_by = new.booked_by and a.status in ('pending','confirmed')
     and (a.appointment_date + a.start_time) >= v_now_pht;
  if v_active >= s.max_active_per_user then
    raise exception 'You already have % upcoming appointments. Cancel one to book another.', v_active;
  end if;

  return new;
end $$;
create trigger trg_appointments_validate before insert on public.appointments
  for each row execute function public.validate_appointment_insert();

-- ---------- Status workflow ----------
create function public.guard_appointment_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role   public.app_role := public.current_app_role();
  v_start  timestamptz := (old.appointment_date + old.start_time) at time zone 'Asia/Manila';
begin
  if auth.uid() is null then return new; end if;

  if new.id <> old.id or new.reference_no <> old.reference_no or new.booked_by <> old.booked_by
     or new.service_id <> old.service_id or new.appointment_date <> old.appointment_date
     or new.start_time <> old.start_time or new.end_time <> old.end_time or new.notes is distinct from old.notes then
    raise exception 'To change the date or time, cancel this appointment and book a new one';
  end if;

  if v_role = 'resident' then
    if old.booked_by <> auth.uid() or new.status <> 'cancelled'
       or old.status not in ('pending','confirmed') or v_start <= now()
       or new.staff_remarks is distinct from old.staff_remarks
       or new.handled_by is distinct from old.handled_by then
      raise exception 'You can only cancel your own upcoming appointments';
    end if;
    return new;
  end if;

  if v_role is null or v_role not in ('admin','secretary') then raise exception 'Not allowed'; end if;

  if new.status <> old.status then
    if not ((old.status = 'pending'   and new.status in ('confirmed','declined','cancelled'))
         or (old.status = 'confirmed' and new.status in ('completed','no_show','cancelled'))) then
      raise exception 'Invalid status change: % to %', old.status, new.status;
    end if;
    if new.status in ('completed','no_show') and v_start > now() then
      raise exception 'An appointment cannot be marked % before it takes place', new.status;
    end if;
    if new.status = 'declined' and coalesce(trim(new.staff_remarks), '') = '' then
      raise exception 'A remark is required when declining an appointment';
    end if;
    new.handled_by := auth.uid();
  end if;
  return new;
end $$;
create trigger trg_appointments_guard before update on public.appointments
  for each row execute function public.guard_appointment_update();

create function public.after_appointment_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('appointment.booked', 'appointments', new.id, '{}'::jsonb);
  elsif new.status <> old.status then
    perform public.write_audit('appointment.status', 'appointments', new.id,
      jsonb_build_object('from', old.status, 'to', new.status));
    if auth.uid() is distinct from new.booked_by then
      perform public.notify_user(new.booked_by, 'Appointment update',
        'Appointment ' || new.reference_no || ' is now ' || replace(new.status::text, '_', ' ') || '.',
        'appointments');
    end if;
  end if;
  return null;
end $$;
create trigger trg_appointments_after after insert or update on public.appointments
  for each row execute function public.after_appointment_change();

-- ---------- Availability for one day (what the booking form shows) ----------
-- Residents cannot read other people's appointments, so availability is
-- exposed only as slot + remaining capacity.
create function public.get_available_slots(p_date date)
returns table (slot_start time, slot_end time, remaining integer)
language plpgsql stable security definer set search_path = public as $$
declare
  s public.appointment_settings;
  h public.office_hours;
begin
  if public.current_app_role() is null then raise exception 'Not authorized'; end if;
  select * into s from public.appointment_settings;
  select * into h from public.office_hours where weekday = extract(dow from p_date)::smallint;
  if not found or not h.is_open then return; end if;
  if exists (select 1 from public.office_closures where closure_date = p_date) then return; end if;
  if p_date > (now() at time zone 'Asia/Manila')::date + s.max_advance_days then return; end if;

  return query
  select g.t::time,
         (g.t + make_interval(mins => s.slot_minutes))::time,
         greatest(s.max_per_slot - (
           select count(*)::int from public.appointments a
            where a.appointment_date = p_date and a.status in ('pending','confirmed')
              and a.start_time < (g.t + make_interval(mins => s.slot_minutes))::time
              and a.end_time > g.t::time), 0)
    from generate_series(p_date::timestamp + h.open_time,
                         p_date::timestamp + h.close_time - make_interval(mins => s.slot_minutes),
                         make_interval(mins => s.slot_minutes)) as g(t)
   where (h.break_start is null
          or not (g.t::time < h.break_end
                  and (g.t + make_interval(mins => s.slot_minutes))::time > h.break_start))
     and (g.t at time zone 'Asia/Manila') >= now() + make_interval(hours => s.min_notice_hours)
   order by g.t;
end $$;

-- ---------- RLS ----------
alter table public.appointment_services enable row level security;
alter table public.office_hours         enable row level security;
alter table public.appointment_settings enable row level security;
alter table public.office_closures      enable row level security;
alter table public.appointments         enable row level security;

-- Configuration: readable by any active user, managed by admin (closures also by secretary)
create policy appt_services_select on public.appointment_services for select to authenticated
  using (public.current_app_role() is not null);
create policy appt_services_admin on public.appointment_services for all to authenticated
  using (public.has_any_role(array['admin'])) with check (public.has_any_role(array['admin']));

create policy office_hours_select on public.office_hours for select to authenticated
  using (public.current_app_role() is not null);
create policy office_hours_admin on public.office_hours for all to authenticated
  using (public.has_any_role(array['admin'])) with check (public.has_any_role(array['admin']));

create policy appt_settings_select on public.appointment_settings for select to authenticated
  using (public.current_app_role() is not null);
create policy appt_settings_update on public.appointment_settings for update to authenticated
  using (public.has_any_role(array['admin'])) with check (public.has_any_role(array['admin']));

create policy closures_select on public.office_closures for select to authenticated
  using (public.current_app_role() is not null);
create policy closures_manage on public.office_closures for all to authenticated
  using (public.has_any_role(array['admin','secretary']))
  with check (public.has_any_role(array['admin','secretary']));

-- Appointments: owner and front-desk staff only
create policy appointments_select on public.appointments for select to authenticated using (
  public.has_any_role(array['admin','secretary'])
  or (public.current_app_role() = 'resident' and booked_by = auth.uid())
);
create policy appointments_insert on public.appointments for insert to authenticated
  with check (public.current_app_role() = 'resident' and booked_by = auth.uid());
create policy appointments_update on public.appointments for update to authenticated
  using (public.has_any_role(array['admin','secretary'])
         or (public.current_app_role() = 'resident' and booked_by = auth.uid()))
  with check (public.has_any_role(array['admin','secretary'])
         or (public.current_app_role() = 'resident' and booked_by = auth.uid()));
