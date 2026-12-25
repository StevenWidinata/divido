-- Two friends can reach for the last serving at the same moment, and a pick can
-- arrive while the creator is locking the bill. Every change to a shared bill
-- now bumps a revision; a save only goes through if nothing changed since the
-- server read the bill, otherwise the server reads again and decides again.

alter table public.shared_bills add column revision bigint not null default 0;

create function private.shared_bills_bump_revision()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  return new;
end;
$$;

revoke all on function private.shared_bills_bump_revision() from public, anon, authenticated;

create trigger shared_bills_bump_revision
  before update on public.shared_bills
  for each row execute function private.shared_bills_bump_revision();

-- Save one person's picks if the bill is still at p_revision. Returns false when
-- it isn't. The update locks the bill's row, so saves for one bill take turns.
create function public.save_shared_picks(p_bill_id bigint, p_person_id text, p_picks jsonb, p_revision bigint)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.shared_bills set updated_at = now()
  where id = p_bill_id and revision = p_revision;
  if not found then
    return false;
  end if;
  insert into public.shared_bill_picks (bill_id, person_id, picks, picked_at)
  values (p_bill_id, p_person_id, p_picks, clock_timestamp())
  on conflict (bill_id, person_id) do update
    set picks = excluded.picks, picked_at = excluded.picked_at;
  return true;
end;
$$;

revoke all on function public.save_shared_picks(bigint, text, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.save_shared_picks(bigint, text, jsonb, bigint) to service_role;
