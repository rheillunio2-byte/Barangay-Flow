-- =====================================================================
-- Barangay-Flow | 0005_staff_support.sql
-- Run AFTER 0001-0004. Lets the staff app record sensitive actions
-- (exporting resident data, printing certificates) in the audit log.
-- Only a fixed list of actions is accepted, so the browser cannot write
-- arbitrary or forged audit entries. Only counts and ids are stored.
-- =====================================================================
create function public.log_client_event(p_action text, p_count integer default 1, p_record uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_any_role(array['admin','secretary']) then
    raise exception 'Not authorized';
  end if;
  if p_action not in ('resident.export', 'resident.import', 'document.print') then
    raise exception 'Unknown action';
  end if;
  perform public.write_audit(p_action, 'client', p_record,
    jsonb_build_object('count', greatest(least(coalesce(p_count, 1), 100000), 0)));
end $$;

revoke execute on function public.log_client_event(text, integer, uuid) from public, anon;
grant  execute on function public.log_client_event(text, integer, uuid) to authenticated;
