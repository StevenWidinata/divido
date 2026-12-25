-- Friends tick what they ate from the shared link.
--
-- Same access model as the other shared_bill tables: only the Next.js server
-- reaches this, with the secret key, after checking the bill's slug.

-- One row per person: everything they picked, replaced as a whole each time.
create table public.shared_bill_picks (
  bill_id bigint not null references public.shared_bills (id) on delete cascade,
  person_id text not null
    check (char_length(person_id) between 1 and 64),
  picks jsonb not null
    check (jsonb_typeof(picks) = 'object' and pg_column_size(picks) < 16384),
  picked_at timestamptz not null default now(),
  -- also covers the foreign key: bill_id comes first
  primary key (bill_id, person_id)
);

comment on table public.shared_bill_picks is
  'What each person says they had on a shared bill: item id -> servings. The creator''s browser takes these in; until it does, the server lays them over the snapshot.';

alter table public.shared_bill_picks enable row level security;

revoke all on table public.shared_bill_picks from anon, authenticated;
grant select, insert, update, delete on table public.shared_bill_picks to service_role;
