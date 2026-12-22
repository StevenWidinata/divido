-- Going live: rate limits, a cap on history size, and a daily cleanup.

-- ---------------------------------------------------------------- rate limits

-- Fixed-window counters. `bucket` is a label plus a hashed client key, e.g.
-- 'scan:ip:<sha256>'; raw IP addresses are never stored.
create table public.rate_limits (
  bucket text not null check (char_length(bucket) between 1 and 200),
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);

comment on table public.rate_limits is
  'Request counters per client and window, for rate limiting the API. Rows older than two days are deleted daily.';

create index rate_limits_window_start_idx on public.rate_limits (window_start);

alter table public.rate_limits enable row level security;
revoke all on table public.rate_limits from anon, authenticated;
grant select, insert, update, delete on table public.rate_limits to service_role;

-- Count one request against each rule, in order:
--   [{ "key": "scan:ip:…", "window": 3600, "max": 10 }, …]
-- Returns the key of the first rule over its limit (later rules are then not
-- counted, so one client hammering away can't use up a shared quota), or null
-- when every rule allows the request.
create function public.take_rate_limits(p_rules jsonb)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r jsonb;
  win integer;
  ws timestamptz;
  n integer;
begin
  if jsonb_typeof(p_rules) is distinct from 'array' or jsonb_array_length(p_rules) > 10 then
    raise exception 'take_rate_limits: rules must be an array of at most 10';
  end if;
  for r in select value from jsonb_array_elements(p_rules) loop
    win := (r->>'window')::integer;
    if win is null or win < 1 or win > 604800 or (r->>'max')::integer is null then
      raise exception 'take_rate_limits: bad rule %', r;
    end if;
    ws := to_timestamp(floor(extract(epoch from now()) / win) * win);
    insert into public.rate_limits as t (bucket, window_start, hits)
    values (r->>'key', ws, 1)
    on conflict (bucket, window_start) do update set hits = t.hits + 1
    returning hits into n;
    if n > (r->>'max')::integer then
      return r->>'key';
    end if;
  end loop;
  return null;
end;
$$;

revoke all on function public.take_rate_limits(jsonb) from public, anon, authenticated;
grant execute on function public.take_rate_limits(jsonb) to service_role;

-- ---------------------------------------------------------------- history cap

-- At most 2000 bills per user: years of normal use, but a bound on what one
-- anonymous account can store. Updates to existing bills are always allowed.
create function private.bills_enforce_cap()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select count(*) from public.bills where user_id = new.user_id) >= 2000
     and not exists (select 1 from public.bills where user_id = new.user_id and id = new.id) then
    raise exception 'history is full' using errcode = 'P0001', hint = 'divido_history_full';
  end if;
  return new;
end;
$$;

create trigger bills_enforce_cap
  before insert on public.bills
  for each row execute function private.bills_enforce_cap();

revoke all on function private.bills_enforce_cap() from public, anon, authenticated;

-- ---------------------------------------------------------------- cleanup

create extension if not exists pg_cron with schema pg_catalog;

-- Runs daily. Deletes shared links past their 90 days, old rate-limit counters,
-- and anonymous accounts older than 30 days that have no bills (a browser that
-- never saved anything, or whose history was emptied). History itself is kept.
create function private.daily_cleanup()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.shared_bills where expires_at < now();
  delete from public.rate_limits where window_start < now() - interval '2 days';
  delete from auth.users u
  where u.is_anonymous
    and u.created_at < now() - interval '30 days'
    and not exists (select 1 from public.bills b where b.user_id = u.id);
end;
$$;

revoke all on function private.daily_cleanup() from public, anon, authenticated;

-- 19:17 UTC is 02:17 in Jakarta, when nobody is splitting a bill.
select cron.schedule('divido-daily-cleanup', '17 19 * * *', 'select private.daily_cleanup()');
