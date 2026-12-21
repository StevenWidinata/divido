-- Bills shared by link.
--
-- Access model: only the Next.js server touches these tables, using the secret
-- key (service_role). Knowing a bill's random slug is what lets someone read it
-- and tick who has paid; knowing its edit token (kept in the creator's browser,
-- stored here only as a SHA-256 hash) is what lets someone change it. anon and
-- authenticated get no grants and no policies, so the Data API can't reach them.

create table public.shared_bills (
  id bigint generated always as identity primary key,
  slug text not null unique
    check (slug ~ '^[A-Za-z0-9_-]{16,32}$'),
  edit_token_hash text not null
    check (edit_token_hash ~ '^[0-9a-f]{64}$'),
  snapshot jsonb not null
    check (jsonb_typeof(snapshot) = 'object' and pg_column_size(snapshot) < 65536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 days')
);

comment on table public.shared_bills is
  'A split bill shared by link. snapshot holds what friends see: names, amounts, items, transfer details.';

-- A row means that person has paid; unticking deletes it.
create table public.shared_bill_payments (
  bill_id bigint not null references public.shared_bills (id) on delete cascade,
  person_id text not null
    check (char_length(person_id) between 1 and 64),
  paid_at timestamptz not null default now(),
  primary key (bill_id, person_id)
);

comment on table public.shared_bill_payments is
  'Who has marked themselves as paid on a shared bill.';

-- For deleting expired bills.
create index shared_bills_expires_at_idx on public.shared_bills (expires_at);

alter table public.shared_bills enable row level security;
alter table public.shared_bill_payments enable row level security;

revoke all on table public.shared_bills, public.shared_bill_payments from anon, authenticated;
grant select, insert, update, delete on table public.shared_bills, public.shared_bill_payments to service_role;
