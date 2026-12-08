-- =====================================================================
-- Barangay-Flow | 0007_reports.sql
-- Run AFTER 0001-0006. One function that returns report totals as JSON.
--
--  * It returns COUNTS AND SUMS ONLY. No names, addresses or contact details.
--  * It returns only the sections the caller's role may see:
--      population, requests, concerns, appointments -> admin, secretary, official
--      finance                                       -> admin, treasurer
--      activity                                      -> admin
--    (An official gets community-level numbers without being able to read any resident record.)
--  * Dates are Philippine calendar days (Asia/Manila), both ends included.
--  * Population is "as of today"; the date range does not apply to it.
-- =====================================================================

create function public.report_summary(
  p_from date,
  p_to date,
  p_document_type uuid default null,
  p_concern_category text default null,
  p_purok text default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_role      public.app_role := public.current_app_role();
  v_from      timestamptz;
  v_to        timestamptz;
  v_today     date := (now() at time zone 'Asia/Manila')::date;
  v_type_name text;
  v_out       jsonb;
  v_section   jsonb;
begin
  if v_role is null or v_role = 'resident' then
    raise exception 'Not authorized';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Choose a valid date range';
  end if;
  if p_to - p_from > 1100 then
    raise exception 'Choose a date range of 3 years or less';
  end if;

  v_from := p_from::timestamp at time zone 'Asia/Manila';
  v_to   := (p_to + 1)::timestamp at time zone 'Asia/Manila';
  if p_document_type is not null then
    select name into v_type_name from public.document_types where id = p_document_type;
  end if;

  v_out := jsonb_build_object('from', p_from, 'to', p_to, 'role', v_role, 'generated_at', now());

  -- ---------------- Population (as of today) ----------------
  if v_role in ('admin', 'secretary', 'official') then
    select jsonb_build_object(
      'total',           (select count(*) from public.residents r where r.status = 'active' and (p_purok is null or r.purok = p_purok)),
      'all_records',     (select count(*) from public.residents r where (p_purok is null or r.purok = p_purok)),
      'linked_accounts', (select count(*) from public.residents r where r.status = 'active' and r.profile_id is not null and (p_purok is null or r.purok = p_purok)),
      'households',      (select count(*) from public.households h where (p_purok is null or h.purok = p_purok)),
      'by_sex', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.k), '[]'::jsonb)
                   from (select r.sex as k, count(*) as n from public.residents r
                          where r.status = 'active' and (p_purok is null or r.purok = p_purok) group by r.sex) x),
      'by_age', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.k), '[]'::jsonb)
                   from (select case when a.yrs < 18 then '0-17' when a.yrs < 60 then '18-59' else '60 and over' end as k, count(*) as n
                           from (select date_part('year', age(v_today, r.birthdate))::int as yrs from public.residents r
                                  where r.status = 'active' and (p_purok is null or r.purok = p_purok)) a
                          group by 1) x),
      'by_civil_status', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.k), '[]'::jsonb)
                   from (select r.civil_status as k, count(*) as n from public.residents r
                          where r.status = 'active' and (p_purok is null or r.purok = p_purok) group by r.civil_status) x),
      'by_status', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.k), '[]'::jsonb)
                   from (select r.status::text as k, count(*) as n from public.residents r
                          where (p_purok is null or r.purok = p_purok) group by r.status) x),
      'by_purok', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.k), '[]'::jsonb)
                   from (select r.purok as k, count(*) as n from public.residents r where r.status = 'active' group by r.purok) x)
    ) into v_section;
    v_out := v_out || jsonb_build_object('population', v_section);
  end if;

  -- ---------------- Document requests (created within the dates) ----------------
  if v_role in ('admin', 'secretary', 'official') then
    with r as (
      select dr.id, dr.status::text as status, dr.created_at, dt.name as type_name
        from public.document_requests dr
        join public.document_types dt on dt.id = dr.document_type_id
       where dr.created_at >= v_from and dr.created_at < v_to
         and (p_document_type is null or dr.document_type_id = p_document_type)
    )
    select jsonb_build_object(
      'total',    (select count(*) from r),
      'released', (select count(*) from r where r.status = 'released'),
      'by_status', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.n desc, x.k), '[]'::jsonb)
                      from (select r.status as k, count(*) as n from r group by r.status) x),
      'by_type',   (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.n desc, x.k), '[]'::jsonb)
                      from (select r.type_name as k, count(*) as n from r group by r.type_name) x),
      'avg_hours_to_decision',
        (select round(avg(extract(epoch from (d.decided - r.created_at)) / 3600)::numeric, 1)
           from r
           join lateral (select min(h.created_at) as decided from public.request_status_history h
                          where h.request_id = r.id and h.to_status in ('approved', 'rejected')) d on d.decided is not null),
      'by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', x.m, 'count', x.n) order by x.m), '[]'::jsonb)
                     from (select to_char(r.created_at at time zone 'Asia/Manila', 'YYYY-MM') as m, count(*) as n from r group by 1) x),
      'released_by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', x.m, 'count', x.n) order by x.m), '[]'::jsonb)
                     from (select to_char(d2.released_at at time zone 'Asia/Manila', 'YYYY-MM') as m, count(*) as n
                             from public.document_requests d2
                            where d2.released_at >= v_from and d2.released_at < v_to
                              and (p_document_type is null or d2.document_type_id = p_document_type)
                            group by 1) x)
    ) into v_section;
    v_out := v_out || jsonb_build_object('requests', v_section);
  end if;

  -- ---------------- Concerns (received within the dates; "open now" is as of today) ----------------
  if v_role in ('admin', 'secretary', 'official') then
    with c as (
      select cn.id, cn.status::text as status, cn.category, cn.created_at, cn.resolved_at
        from public.concerns cn
       where cn.created_at >= v_from and cn.created_at < v_to
         and (p_concern_category is null or cn.category = p_concern_category)
    )
    select jsonb_build_object(
      'total',    (select count(*) from c),
      'resolved', (select count(*) from c where c.status = 'resolved'),
      'open_now', (select count(*) from public.concerns cn
                    where cn.status in ('submitted', 'under_review', 'in_progress')
                      and (p_concern_category is null or cn.category = p_concern_category)),
      'avg_days_to_resolve', (select round(avg(extract(epoch from (c.resolved_at - c.created_at)) / 86400)::numeric, 1)
                                from c where c.resolved_at is not null),
      'by_status',   (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.n desc, x.k), '[]'::jsonb)
                        from (select c.status as k, count(*) as n from c group by c.status) x),
      'by_category', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.n desc, x.k), '[]'::jsonb)
                        from (select c.category as k, count(*) as n from c group by c.category) x),
      'by_month',    (select coalesce(jsonb_agg(jsonb_build_object('month', x.m, 'count', x.n) order by x.m), '[]'::jsonb)
                        from (select to_char(c.created_at at time zone 'Asia/Manila', 'YYYY-MM') as m, count(*) as n from c group by 1) x),
      'resolved_by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', x.m, 'count', x.n) order by x.m), '[]'::jsonb)
                        from (select to_char(c2.resolved_at at time zone 'Asia/Manila', 'YYYY-MM') as m, count(*) as n
                                from public.concerns c2
                               where c2.resolved_at >= v_from and c2.resolved_at < v_to
                                 and (p_concern_category is null or c2.category = p_concern_category)
                               group by 1) x)
    ) into v_section;
    v_out := v_out || jsonb_build_object('concerns', v_section);
  end if;

  -- ---------------- Appointments (by appointment date) ----------------
  if v_role in ('admin', 'secretary', 'official') then
    with a as (
      select ap.id, ap.status::text as status, ap.appointment_date, s.name as service_name
        from public.appointments ap
        join public.appointment_services s on s.id = ap.service_id
       where ap.appointment_date between p_from and p_to
    )
    select jsonb_build_object(
      'total',     (select count(*) from a),
      'completed', (select count(*) from a where a.status = 'completed'),
      'no_show',   (select count(*) from a where a.status = 'no_show'),
      'by_status',  (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.n desc, x.k), '[]'::jsonb)
                       from (select a.status as k, count(*) as n from a group by a.status) x),
      'by_service', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.n desc, x.k), '[]'::jsonb)
                       from (select a.service_name as k, count(*) as n from a group by a.service_name) x),
      'by_month',   (select coalesce(jsonb_agg(jsonb_build_object('month', x.m, 'count', x.n) order by x.m), '[]'::jsonb)
                       from (select to_char(a.appointment_date, 'YYYY-MM') as m, count(*) as n from a group by 1) x)
    ) into v_section;
    v_out := v_out || jsonb_build_object('appointments', v_section);
  end if;

  -- ---------------- Finance (recorded payments within the dates) ----------------
  if v_role in ('admin', 'treasurer') then
    with pay as (
      select pm.amount, pm.method, pm.status::text as status, pm.paid_at,
             coalesce(pm.service_name, 'Other payments') as service
        from public.payments pm
       where pm.paid_at >= v_from and pm.paid_at < v_to
         and (p_document_type is null or pm.service_name = v_type_name)
    )
    select jsonb_build_object(
      'collected',     (select coalesce(sum(pay.amount), 0) from pay where pay.status = 'recorded'),
      'recorded_count',(select count(*) from pay where pay.status = 'recorded'),
      'voided_count',  (select count(*) from pay where pay.status = 'voided'),
      'voided_amount', (select coalesce(sum(pay.amount), 0) from pay where pay.status = 'voided'),
      'by_method',  (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n, 'total', x.t) order by x.t desc, x.k), '[]'::jsonb)
                       from (select pay.method as k, count(*) as n, sum(pay.amount) as t from pay where pay.status = 'recorded' group by pay.method) x),
      'by_service', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n, 'total', x.t) order by x.t desc, x.k), '[]'::jsonb)
                       from (select pay.service as k, count(*) as n, sum(pay.amount) as t from pay where pay.status = 'recorded' group by pay.service) x),
      'by_month',   (select coalesce(jsonb_agg(jsonb_build_object('month', x.m, 'count', x.n, 'total', x.t) order by x.m), '[]'::jsonb)
                       from (select to_char(pay.paid_at at time zone 'Asia/Manila', 'YYYY-MM') as m, count(*) as n, sum(pay.amount) as t
                               from pay where pay.status = 'recorded' group by 1) x)
    ) into v_section;
    v_out := v_out || jsonb_build_object('finance', v_section);
  end if;

  -- ---------------- Activity log (administrator only) ----------------
  if v_role = 'admin' then
    select jsonb_build_object(
      'total',     (select count(*) from public.audit_log l where l.created_at >= v_from and l.created_at < v_to),
      'by_action', (select coalesce(jsonb_agg(jsonb_build_object('label', x.k, 'count', x.n) order by x.n desc, x.k), '[]'::jsonb)
                      from (select l.action as k, count(*) as n from public.audit_log l
                             where l.created_at >= v_from and l.created_at < v_to group by l.action) x),
      'by_month',  (select coalesce(jsonb_agg(jsonb_build_object('month', x.m, 'count', x.n) order by x.m), '[]'::jsonb)
                      from (select to_char(l.created_at at time zone 'Asia/Manila', 'YYYY-MM') as m, count(*) as n
                              from public.audit_log l where l.created_at >= v_from and l.created_at < v_to group by 1) x)
    ) into v_section;
    v_out := v_out || jsonb_build_object('activity', v_section);
  end if;

  return v_out;
end $$;

revoke execute on function public.report_summary(date, date, uuid, text, text) from public, anon;
grant  execute on function public.report_summary(date, date, uuid, text, text) to authenticated;

-- ---------- Audit event for report exports (replaces the 0006 version) ----------
create or replace function public.log_client_event(p_action text, p_count integer default 1, p_record uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_action in ('resident.export', 'resident.import', 'document.print') then
    if not public.has_any_role(array['admin', 'secretary']) then raise exception 'Not authorized'; end if;
  elsif p_action in ('payment.export', 'payment.print') then
    if not public.has_any_role(array['admin', 'treasurer']) then raise exception 'Not authorized'; end if;
  elsif p_action = 'report.export' then
    if not public.has_any_role(array['admin', 'secretary', 'treasurer', 'official']) then raise exception 'Not authorized'; end if;
  else
    raise exception 'Unknown action';
  end if;
  perform public.write_audit(p_action, 'client', p_record,
    jsonb_build_object('count', greatest(least(coalesce(p_count, 1), 100000), 0)));
end $$;
