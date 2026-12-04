-- Shared parts catalog for Partwise.
-- Public visitors may read product details; only allowlisted admins may change them.

create table if not exists public.catalog_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  brand text not null check (char_length(trim(brand)) > 0),
  model text not null check (char_length(trim(model)) > 0),
  category text not null default 'Other',
  price numeric(10, 2) not null check (price >= 0),
  description text not null default '',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.catalog_admins enable row level security;
alter table public.products enable row level security;

revoke all on public.catalog_admins from anon, authenticated;
grant select on public.catalog_admins to authenticated;
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;

drop policy if exists "admins can read their own allowlist row" on public.catalog_admins;
create policy "admins can read their own allowlist row"
  on public.catalog_admins for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "products are publicly readable" on public.products;
create policy "products are publicly readable"
  on public.products for select to anon, authenticated
  using (true);

drop policy if exists "allowlisted admins can add products" on public.products;
create policy "allowlisted admins can add products"
  on public.products for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and exists (
      select 1 from public.catalog_admins a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "allowlisted admins can edit products" on public.products;
create policy "allowlisted admins can edit products"
  on public.products for update to authenticated
  using (
    exists (
      select 1 from public.catalog_admins a
      where a.user_id = (select auth.uid())
    )
  )
  with check (
    created_by = (select auth.uid())
    and exists (
      select 1 from public.catalog_admins a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "allowlisted admins can remove products" on public.products;
create policy "allowlisted admins can remove products"
  on public.products for delete to authenticated
  using (
    exists (
      select 1 from public.catalog_admins a
      where a.user_id = (select auth.uid())
    )
  );

-- After creating your admin account in Supabase Authentication > Users,
-- allowlist that account in the SQL Editor with its auth user UUID:
-- insert into public.catalog_admins (user_id) values ('PASTE-USER-UUID-HERE');
