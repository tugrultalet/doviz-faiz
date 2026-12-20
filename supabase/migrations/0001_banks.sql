-- Servet / Bankalar şeması: hesaplar, aylık bakiye kayıtları ve özel "statements" depolama alanı.
-- Bu dosya yalnızca yazıldı; Supabase projesine kontrolcü (controller) tarafından uygulanır ve doğrulanır.
-- Veriler çok hassastır: iki tabloda RLS açık, bucket özel, erişim yalnızca kayıt sahibine aittir.

-- ---------------------------------------------------------------------------
-- Tablolar
-- ---------------------------------------------------------------------------

create table if not exists public.accounts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade default auth.uid(),
  bank       text not null,
  owner      text not null check (owner in ('personal', 'company')),
  kind       text not null,
  currency   text not null check (currency in ('TRY', 'USD', 'EUR', 'GOLD_GRAM')),
  key        text not null,
  created_at timestamptz not null default now(),
  unique (user_id, key)
);

create table if not exists public.balance_snapshots (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade default auth.uid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  month      date not null check (month = date_trunc('month', month)::date), -- ayın ilk günü
  amount     numeric not null, -- negatif olabilir (kredi kartı borcu, eksi hesap)
  confidence numeric check (confidence between 0 and 1),
  created_at timestamptz not null default now(),
  unique (account_id, month)
);

create index if not exists balance_snapshots_user_month_idx
  on public.balance_snapshots (user_id, month);

-- ---------------------------------------------------------------------------
-- Satır düzeyi güvenlik (RLS)
-- ---------------------------------------------------------------------------

alter table public.accounts enable row level security;
alter table public.balance_snapshots enable row level security;

create policy "accounts_select_own" on public.accounts
  for select using (user_id = (select auth.uid()));
create policy "accounts_insert_own" on public.accounts
  for insert with check (user_id = (select auth.uid()));
create policy "accounts_update_own" on public.accounts
  for update using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "accounts_delete_own" on public.accounts
  for delete using (user_id = (select auth.uid()));

create policy "balance_snapshots_select_own" on public.balance_snapshots
  for select using (user_id = (select auth.uid()));
create policy "balance_snapshots_insert_own" on public.balance_snapshots
  for insert with check (user_id = (select auth.uid()));
create policy "balance_snapshots_update_own" on public.balance_snapshots
  for update using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "balance_snapshots_delete_own" on public.balance_snapshots
  for delete using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Depolama: özel "statements" bucket'ı (yol: <user_id>/<dosya>)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('statements', 'statements', false, 10485760,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types,
      public = false;

create policy "statements_select_own" on storage.objects
  for select using (
    bucket_id = 'statements'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "statements_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'statements'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "statements_delete_own" on storage.objects
  for delete using (
    bucket_id = 'statements'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
