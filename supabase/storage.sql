-- Run after the product table and catalog_admins allowlist exist.
-- First create a PUBLIC Storage bucket named `product-images` in Supabase > Storage.

alter table public.products add column if not exists image_url text;
alter table public.products add column if not exists image_path text;

-- A public bucket lets customer pages display product photos without sign-in.
-- Uploads and deletes remain restricted to allowlisted catalog admins.
drop policy if exists "allowlisted admins can upload product images" on storage.objects;
create policy "allowlisted admins can upload product images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.catalog_admins a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "allowlisted admins can delete product images" on storage.objects;
create policy "allowlisted admins can delete product images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.catalog_admins a
      where a.user_id = (select auth.uid())
    )
  );
