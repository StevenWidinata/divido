-- Bill history, one row per scanned bill, owned by a Supabase Auth user.
--
-- Divido has no sign-up: each browser gets an anonymous Auth user the first
-- time it saves a bill. As with shared_bills, only the Next.js server reads and
-- writes this table, with the secret key, after verifying the user's JWT; it
-- always filters by that user's id. anon and authenticated get no grants. The
-- ownership policies below are defense in depth: they keep rows private even if
-- a grant is ever added for direct access from the browser.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.bills (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- made in the browser when the receipt is scanned; unique per user
  id uuid not null,
  -- the full editable bill: items, charges, people, who ate what, share link
  session jsonb not null
    check (jsonb_typeof(session) = 'object' and pg_column_size(session) < 131072),
  merchant text check (char_length(merchant) <= 120),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  total numeric not null,
  scanned_at timestamptz not null,
  payer_id text check (char_length(payer_id) between 1 and 64),
  -- [{ "id", "name", "amount" }]: what each person owes for this bill
  people jsonb not null
    check (jsonb_typeof(people) = 'array' and jsonb_array_length(people) between 1 and 30),
  -- ids of people who have transferred
  paid text[] not null default '{}' check (cardinality(paid) <= 30),
  -- what is still to be transferred to the payer; kept by a trigger
  outstanding numeric not null default 0,
  shared_bill_id bigint references public.shared_bills (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

comment on table public.bills is
  'Bill history: every bill a user scanned, with what each person owes and who has paid.';

-- The history list, newest receipt first.
create index bills_user_scanned_idx on public.bills (user_id, scanned_at desc, id);
-- "Who still owes you": only bills with money outstanding.
create index bills_user_outstanding_idx on public.bills (user_id) where outstanding > 0;
-- FK lookups from shared_bill_payments triggers and ON DELETE SET NULL.
create index bills_shared_bill_id_idx on public.bills (shared_bill_id) where shared_bill_id is not null;

alter table public.bills enable row level security;

revoke all on table public.bills from anon, authenticated;
grant select, insert, update, delete on table public.bills to service_role;

create policy "owners read their bills" on public.bills
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "owners add their bills" on public.bills
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "owners change their bills" on public.bills
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "owners delete their bills" on public.bills
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Outstanding = what everyone except the payer still has to transfer.
create function private.bills_set_outstanding()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.paid := coalesce(
    array(
      select distinct p from unnest(new.paid) as p
      where p in (select e->>'id' from jsonb_array_elements(new.people) as e)
      order by p
    ),
    '{}'
  );
  new.outstanding := coalesce(
    (
      select sum((e->>'amount')::numeric)
      from jsonb_array_elements(new.people) as e
      where (e->>'id') is distinct from new.payer_id
        and not ((e->>'id') = any (new.paid))
    ),
    0
  );
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger bills_set_outstanding
  before insert or update on public.bills
  for each row execute function private.bills_set_outstanding();

-- When someone ticks "sudah transfer" on a shared link, copy it into the
-- history row of the bill that link belongs to. Skipped while the shared bill
-- itself is being deleted (it expired), so history keeps the last known state.
create function private.sync_bill_payments()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  sid bigint := coalesce(new.bill_id, old.bill_id);
begin
  if not exists (select 1 from public.shared_bills where id = sid) then
    return null;
  end if;
  update public.bills
  set paid = coalesce(
    array(select person_id from public.shared_bill_payments where bill_id = sid order by person_id),
    '{}'
  )
  where shared_bill_id = sid;
  return null;
end;
$$;

create trigger shared_bill_payments_sync
  after insert or delete on public.shared_bill_payments
  for each row execute function private.sync_bill_payments();

revoke all on function private.bills_set_outstanding() from public, anon, authenticated;
revoke all on function private.sync_bill_payments() from public, anon, authenticated;
