-- DCDS Phase 5: Creator-to-Commerce Studio.
-- Development-first implementation. Checkout and creator payouts are deliberately disabled.
-- Product files are private; published listings expose only a safe product-card view.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table if not exists public.dcds_creator_commerce_controls (
  singleton_id boolean primary key default true check (singleton_id),
  marketplace_enabled boolean not null default true,
  creator_submissions_enabled boolean not null default true,
  checkout_enabled boolean not null default false,
  creator_payouts_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.dcds_creator_commerce_controls(singleton_id)
values (true)
on conflict (singleton_id) do nothing;

alter table public.dcds_creator_commerce_controls enable row level security;
revoke all on public.dcds_creator_commerce_controls from public, anon, authenticated;
grant select (singleton_id, marketplace_enabled, creator_submissions_enabled, checkout_enabled, creator_payouts_enabled)
  on public.dcds_creator_commerce_controls to anon, authenticated;

drop policy if exists "Public read creator commerce availability" on public.dcds_creator_commerce_controls;
create policy "Public read creator commerce availability"
  on public.dcds_creator_commerce_controls
  for select to anon, authenticated
  using (true);

-- First release: only DCDS-admin-reviewed adults may submit products.
-- The separate under-18 creator + guardian workflow is not enabled in this release.
create table if not exists public.dcds_creator_eligibility (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  age_band text not null check (age_band in ('13_17','18_plus','under_13')),
  eligibility_status text not null default 'pending'
    check (eligibility_status in ('pending','approved','rejected','blocked_minor')),
  declaration_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (eligibility_status = 'approved' and age_band = '18_plus' and reviewed_at is not null and reviewed_by is not null)
    or (eligibility_status = 'pending' and reviewed_at is null and reviewed_by is null)
    or (eligibility_status = 'rejected' and reviewed_at is not null and reviewed_by is not null)
    or (eligibility_status = 'blocked_minor' and age_band in ('13_17','under_13'))
  )
);

alter table public.dcds_creator_eligibility enable row level security;
revoke all on public.dcds_creator_eligibility from public, anon, authenticated;
grant select (id,user_id,age_band,eligibility_status,declaration_at,reviewed_at,created_at,updated_at)
  on public.dcds_creator_eligibility to authenticated;
grant insert (user_id,age_band,eligibility_status)
  on public.dcds_creator_eligibility to authenticated;

drop policy if exists "Creators view own eligibility" on public.dcds_creator_eligibility;
create policy "Creators view own eligibility"
  on public.dcds_creator_eligibility for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "DCDS admins view creator eligibility" on public.dcds_creator_eligibility;
create policy "DCDS admins view creator eligibility"
  on public.dcds_creator_eligibility for select to authenticated
  using ((select public.is_dcds_admin()));

drop policy if exists "Creators submit own creator eligibility declaration" on public.dcds_creator_eligibility;
create policy "Creators submit own creator eligibility declaration"
  on public.dcds_creator_eligibility for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and age_band = '18_plus'
    and eligibility_status = 'pending'
  );

create table if not exists public.dcds_creator_eligibility_reviews (
  id uuid primary key default gen_random_uuid(),
  eligibility_id uuid not null references public.dcds_creator_eligibility(id) on delete cascade,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  verification_reference text not null check (char_length(btrim(verification_reference)) between 8 and 160),
  internal_note text not null default '' check (char_length(internal_note) <= 2000),
  created_at timestamptz not null default now(),
  unique (eligibility_id)
);

alter table public.dcds_creator_eligibility_reviews enable row level security;
revoke all on public.dcds_creator_eligibility_reviews from public, anon, authenticated;
grant select on public.dcds_creator_eligibility_reviews to authenticated;
drop policy if exists "DCDS admins view private creator eligibility reviews" on public.dcds_creator_eligibility_reviews;
create policy "DCDS admins view private creator eligibility reviews"
  on public.dcds_creator_eligibility_reviews for select to authenticated
  using ((select public.is_dcds_admin()));

create or replace function private.dcds_admin_review_creator_eligibility(
  p_eligibility_id uuid,
  p_action text,
  p_verification_reference text default null,
  p_internal_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.dcds_creator_eligibility%rowtype;
  v_status text;
  v_reference text := nullif(pg_catalog.btrim(coalesce(p_verification_reference,'')), '');
  v_note text := pg_catalog.left(coalesce(p_internal_note,''),2000);
begin
  if (select auth.uid()) is null or not (select public.is_dcds_admin()) then
    raise exception 'Registered DCDS administrator access is required.' using errcode = '42501';
  end if;
  select * into v_row from public.dcds_creator_eligibility where id=p_eligibility_id for update;
  if not found then raise exception 'Creator eligibility request was not found.' using errcode = 'P0002'; end if;
  v_status := case p_action when 'approve_adult' then 'approved' when 'reject' then 'rejected' when 'block_minor' then 'blocked_minor' else null end;
  if v_status is null then raise exception 'Unsupported creator eligibility review action.' using errcode = '22023'; end if;
  if p_action = 'approve_adult' and (v_row.age_band <> '18_plus' or v_reference is null or char_length(v_reference) < 8) then
    raise exception 'Only an 18+ creator with a recorded DCDS age-verification reference can be approved.' using errcode = '42501';
  end if;
  if p_action = 'block_minor' and v_row.age_band not in ('13_17','under_13') then
    raise exception 'The minor block action is only for under-18 requests.' using errcode = '22023';
  end if;
  update public.dcds_creator_eligibility
     set eligibility_status=v_status, reviewed_at=pg_catalog.now(), reviewed_by=(select auth.uid()), updated_at=pg_catalog.now()
   where id=p_eligibility_id;
  insert into public.dcds_creator_eligibility_reviews(eligibility_id,reviewer_user_id,verification_reference,internal_note)
  values(p_eligibility_id,(select auth.uid()),coalesce(v_reference,'Not approved for creator commerce in this release.'),v_note)
  on conflict(eligibility_id) do update set reviewer_user_id=excluded.reviewer_user_id,
    verification_reference=excluded.verification_reference,internal_note=excluded.internal_note,created_at=pg_catalog.now();
  return pg_catalog.jsonb_build_object('success',true,'eligibility_id',p_eligibility_id,'status',v_status);
end;
$$;
revoke all on function private.dcds_admin_review_creator_eligibility(uuid,text,text,text) from public, anon, authenticated;
grant execute on function private.dcds_admin_review_creator_eligibility(uuid,text,text,text) to authenticated;

create or replace function public.dcds_admin_review_creator_eligibility(
  p_eligibility_id uuid, p_action text, p_verification_reference text default null, p_internal_note text default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $ select private.dcds_admin_review_creator_eligibility(p_eligibility_id,p_action,p_verification_reference,p_internal_note); $;
revoke all on function public.dcds_admin_review_creator_eligibility(uuid,text,text,text) from public, anon;
grant execute on function public.dcds_admin_review_creator_eligibility(uuid,text,text,text) to authenticated;

create or replace view public.dcds_creator_public_commerce_status
with (security_invoker = true)
as
select marketplace_enabled, creator_submissions_enabled, checkout_enabled, creator_payouts_enabled
from public.dcds_creator_commerce_controls
where singleton_id = true;

grant select on public.dcds_creator_public_commerce_status to anon, authenticated;

create table if not exists public.dcds_creator_products (
  id uuid primary key default gen_random_uuid(),
  creator_user_id uuid not null references auth.users(id) on delete cascade,
  creator_display_name text not null check (char_length(btrim(creator_display_name)) between 1 and 60),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 3 and 140),
  short_description text not null check (char_length(btrim(short_description)) between 20 and 260),
  description text not null check (char_length(btrim(description)) between 40 and 5000),
  category text not null check (category in (
    'design-assets','templates','ebooks-guides','video-audio','ai-resources',
    'software-code','business-tools','learning-resources','other'
  )),
  product_type text not null check (product_type in (
    'ebook','template','graphic-pack','video','audio','prompt-pack','software','source-code','document','other'
  )),
  price_amount numeric(14,2) not null check (price_amount > 0),
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  preview_url text check (preview_url is null or preview_url ~* '^https://[^[:space:]]+$'),
  license_type text not null check (license_type in ('original','licensed','public_domain')),
  license_terms text not null check (char_length(btrim(license_terms)) between 20 and 1500),
  ownership_attested boolean not null default false,
  ownership_statement text not null check (char_length(btrim(ownership_statement)) between 30 and 1200),
  refund_terms text not null check (char_length(btrim(refund_terms)) between 30 and 1500),
  moderation_status text not null default 'draft'
    check (moderation_status in ('draft','submitted','reviewing','changes_requested','published','rejected','archived')),
  creator_feedback text check (creator_feedback is null or char_length(creator_feedback) <= 1500),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((moderation_status = 'published' and published_at is not null) or moderation_status <> 'published')
);

create index if not exists dcds_creator_products_creator_updated_idx
  on public.dcds_creator_products(creator_user_id, updated_at desc);
create index if not exists dcds_creator_products_marketplace_idx
  on public.dcds_creator_products(moderation_status, published_at desc);
create index if not exists dcds_creator_products_category_idx
  on public.dcds_creator_products(category, currency, price_amount)
  where moderation_status = 'published';

alter table public.dcds_creator_products enable row level security;
revoke all on public.dcds_creator_products from public, anon, authenticated;

grant select (
  id, creator_display_name, title, slug, short_description, description, category, product_type,
  price_amount, currency, preview_url, license_type, license_terms, refund_terms, moderation_status, published_at
) on public.dcds_creator_products to anon;

grant select (
  id, creator_display_name, title, slug, short_description, description, category, product_type,
  price_amount, currency, preview_url, license_type, license_terms, refund_terms,
  moderation_status, creator_feedback, published_at, created_at, updated_at
) on public.dcds_creator_products to authenticated;

grant insert (
  creator_user_id, creator_display_name, title, slug, short_description, description, category,
  product_type, price_amount, currency, preview_url, license_type, license_terms,
  ownership_attested, ownership_statement, refund_terms
) on public.dcds_creator_products to authenticated;

grant update (
  creator_display_name, title, slug, short_description, description, category, product_type,
  price_amount, currency, preview_url, license_type, license_terms,
  ownership_attested, ownership_statement, refund_terms, updated_at
) on public.dcds_creator_products to authenticated;

drop policy if exists "Public view published creator products" on public.dcds_creator_products;
create policy "Public view published creator products"
  on public.dcds_creator_products for select to anon, authenticated
  using (moderation_status = 'published');

drop policy if exists "Creators view their own products" on public.dcds_creator_products;
create policy "Creators view their own products"
  on public.dcds_creator_products for select to authenticated
  using (creator_user_id = (select auth.uid()));

drop policy if exists "DCDS admins view all creator products" on public.dcds_creator_products;
create policy "DCDS admins view all creator products"
  on public.dcds_creator_products for select to authenticated
  using ((select public.is_dcds_admin()));

drop policy if exists "Creators create their own drafts" on public.dcds_creator_products;
create policy "Creators create their own drafts"
  on public.dcds_creator_products for insert to authenticated
  with check (
    creator_user_id = (select auth.uid())
    and moderation_status = 'draft'
    and exists (
      select 1 from public.dcds_creator_eligibility e
      join public.dcds_creator_commerce_controls c on c.singleton_id = true
      where e.user_id = (select auth.uid())
        and e.age_band = '18_plus' and e.eligibility_status = 'approved'
        and c.marketplace_enabled and c.creator_submissions_enabled
    )
  );

drop policy if exists "Creators edit draft or returned products" on public.dcds_creator_products;
create policy "Creators edit draft or returned products"
  on public.dcds_creator_products for update to authenticated
  using (
    creator_user_id = (select auth.uid())
    and moderation_status in ('draft','changes_requested')
    and exists (
      select 1 from public.dcds_creator_eligibility e
      join public.dcds_creator_commerce_controls c on c.singleton_id = true
      where e.user_id = (select auth.uid())
        and e.age_band = '18_plus' and e.eligibility_status = 'approved'
        and c.marketplace_enabled and c.creator_submissions_enabled
    )
  )
  with check (
    creator_user_id = (select auth.uid())
    and moderation_status in ('draft','changes_requested')
    and exists (
      select 1 from public.dcds_creator_eligibility e
      join public.dcds_creator_commerce_controls c on c.singleton_id = true
      where e.user_id = (select auth.uid())
        and e.age_band = '18_plus' and e.eligibility_status = 'approved'
        and c.marketplace_enabled and c.creator_submissions_enabled
    )
  );

create table if not exists public.dcds_creator_product_assets (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.dcds_creator_products(id) on delete cascade,
  creator_user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 180),
  mime_type text not null check (mime_type in (
    'application/pdf','application/zip','application/x-zip-compressed',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg','image/png','image/webp','video/mp4','video/webm','audio/mpeg','audio/mp4',
    'text/plain'
  )),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 104857600),
  created_at timestamptz not null default now(),
  unique(product_id),
  check (
    split_part(storage_path,'/',1) = creator_user_id::text
    and split_part(storage_path,'/',2) = product_id::text
  )
);

create index if not exists dcds_creator_assets_owner_idx
  on public.dcds_creator_product_assets(creator_user_id, created_at desc);

alter table public.dcds_creator_product_assets enable row level security;
revoke all on public.dcds_creator_product_assets from public, anon, authenticated;
grant select, insert, delete on public.dcds_creator_product_assets to authenticated;

-- Use a private authorization helper for asset/storage policies so creator UUID columns
-- never need to be exposed as direct Data API read privileges.
create or replace function private.dcds_creator_can_manage_product_file(p_product_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.dcds_creator_products p
    join public.dcds_creator_eligibility e on e.user_id = p.creator_user_id
    join public.dcds_creator_commerce_controls c on c.singleton_id = true
    where p.id = p_product_id
      and p.creator_user_id = (select auth.uid())
      and p.moderation_status in ('draft','changes_requested')
      and e.age_band = '18_plus'
      and e.eligibility_status = 'approved'
      and c.marketplace_enabled
      and c.creator_submissions_enabled
  );
$$;
revoke all on function private.dcds_creator_can_manage_product_file(uuid) from public, anon, authenticated;
grant execute on function private.dcds_creator_can_manage_product_file(uuid) to authenticated;

drop policy if exists "Creators view own product file records" on public.dcds_creator_product_assets;
create policy "Creators view own product file records"
  on public.dcds_creator_product_assets for select to authenticated
  using (creator_user_id = (select auth.uid()));

drop policy if exists "DCDS admins view product file records" on public.dcds_creator_product_assets;
create policy "DCDS admins view product file records"
  on public.dcds_creator_product_assets for select to authenticated
  using ((select public.is_dcds_admin()));

drop policy if exists "Creators attach files to own editable products" on public.dcds_creator_product_assets;
create policy "Creators attach files to own editable products"
  on public.dcds_creator_product_assets for insert to authenticated
  with check (
    creator_user_id = (select auth.uid())
    and (select private.dcds_creator_can_manage_product_file(product_id))
  );

drop policy if exists "Creators remove files from own editable products" on public.dcds_creator_product_assets;
create policy "Creators remove files from own editable products"
  on public.dcds_creator_product_assets for delete to authenticated
  using (
    creator_user_id = (select auth.uid())
    and (select private.dcds_creator_can_manage_product_file(product_id))
  );

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'dcds-creator-product-files',
  'dcds-creator-product-files',
  false,
  104857600,
  array[
    'application/pdf','application/zip','application/x-zip-compressed',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg','image/png','image/webp','video/mp4','video/webm','audio/mpeg','audio/mp4','text/plain'
  ]::text[]
)
on conflict(id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Creators upload files to own editable products" on storage.objects;
create policy "Creators upload files to own editable products"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'dcds-creator-product-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}

drop policy if exists "Creators and admins read private creator product files" on storage.objects;
create policy "Creators and admins read private creator product files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'dcds-creator-product-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_dcds_admin())
    )
  );

drop policy if exists "Creators and admins remove private creator product files" on storage.objects;
create policy "Creators and admins remove private creator product files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'dcds-creator-product-files'
    and (
      (select public.is_dcds_admin())
      or (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}

create table if not exists public.dcds_creator_product_review_events (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.dcds_creator_products(id) on delete cascade,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('submitted','reviewing','changes_requested','published','rejected','archived')),
  creator_message text check (creator_message is null or char_length(creator_message) <= 1500),
  internal_note text check (internal_note is null or char_length(internal_note) <= 3000),
  created_at timestamptz not null default now()
);

alter table public.dcds_creator_product_review_events enable row level security;
revoke all on public.dcds_creator_product_review_events from public, anon, authenticated;
grant select on public.dcds_creator_product_review_events to authenticated;

drop policy if exists "Only DCDS admins view creator product review audit" on public.dcds_creator_product_review_events;
create policy "Only DCDS admins view creator product review audit"
  on public.dcds_creator_product_review_events for select to authenticated
  using ((select public.is_dcds_admin()));

create or replace function private.dcds_creator_touch_product()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists dcds_creator_products_touch_updated_at on public.dcds_creator_products;
create trigger dcds_creator_products_touch_updated_at
before update on public.dcds_creator_products
for each row execute function private.dcds_creator_touch_product();

create or replace function private.dcds_submit_creator_product(p_product_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.dcds_creator_products%rowtype;
  v_asset_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to submit a creator product.' using errcode = '28000';
  end if;

  select * into v_product
  from public.dcds_creator_products
  where id = p_product_id and creator_user_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'Creator product was not found.' using errcode = 'P0002';
  end if;

  if v_product.moderation_status not in ('draft','changes_requested') then
    raise exception 'Only a draft or returned product can be submitted.' using errcode = '55000';
  end if;

  if not exists (
    select 1 from public.dcds_creator_commerce_controls c
    join public.dcds_creator_eligibility e on e.user_id = (select auth.uid())
    where c.singleton_id = true and c.marketplace_enabled and c.creator_submissions_enabled
      and e.age_band = '18_plus' and e.eligibility_status = 'approved'
  ) then
    raise exception 'Creator submissions are available only to DCDS-approved adult creators in this release.' using errcode = '42501';
  end if;

  if v_product.ownership_attested is not true
     or char_length(btrim(v_product.ownership_statement)) < 30
     or char_length(btrim(v_product.license_terms)) < 20
     or char_length(btrim(v_product.refund_terms)) < 30 then
    raise exception 'Complete the ownership, licence and refund declarations before submitting.' using errcode = '23514';
  end if;

  select count(*) into v_asset_count
  from public.dcds_creator_product_assets a
  join storage.objects o
    on o.bucket_id = 'dcds-creator-product-files'
   and o.name = a.storage_path
  where a.product_id = p_product_id
    and a.creator_user_id = (select auth.uid());

  if v_asset_count <> 1 then
    raise exception 'Upload one original product file before submitting.' using errcode = '23514';
  end if;

  update public.dcds_creator_products
     set moderation_status = 'submitted',
         creator_feedback = null,
         updated_at = pg_catalog.now()
   where id = p_product_id;

  return pg_catalog.jsonb_build_object('success', true, 'product_id', p_product_id, 'status', 'submitted');
end;
$$;

revoke all on function private.dcds_submit_creator_product(uuid) from public, anon;
grant execute on function private.dcds_submit_creator_product(uuid) to authenticated;

create or replace function public.dcds_submit_creator_product(p_product_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.dcds_submit_creator_product(p_product_id);
$$;

revoke all on function public.dcds_submit_creator_product(uuid) from public, anon;
grant execute on function public.dcds_submit_creator_product(uuid) to authenticated;

create or replace function private.dcds_admin_review_creator_product(
  p_product_id uuid,
  p_action text,
  p_creator_message text default null,
  p_internal_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.dcds_creator_products%rowtype;
  v_target_status text;
  v_message text := nullif(pg_catalog.btrim(coalesce(p_creator_message,'')),'');
  v_internal text := nullif(pg_catalog.btrim(coalesce(p_internal_note,'')),'');
begin
  if (select auth.uid()) is null or not (select public.is_dcds_admin()) then
    raise exception 'Registered DCDS administrator access is required.' using errcode = '42501';
  end if;

  v_target_status := case p_action
    when 'request_changes' then 'changes_requested'
    when 'publish' then 'published'
    when 'reject' then 'rejected'
    when 'archive' then 'archived'
    when 'start_review' then 'reviewing'
    else null
  end;

  if v_target_status is null then
    raise exception 'Unsupported creator product review action.' using errcode = '22023';
  end if;

  select * into v_product
  from public.dcds_creator_products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'Creator product was not found.' using errcode = 'P0002';
  end if;

  if p_action in ('request_changes','reject') and (v_message is null or char_length(v_message) < 15) then
    raise exception 'Provide a clear creator-facing explanation before returning or rejecting a product.' using errcode = '22023';
  end if;

  if p_action = 'publish' then
    if v_product.moderation_status not in ('submitted','reviewing') then
      raise exception 'Only a submitted product can be published.' using errcode = '55000';
    end if;
    if not exists (
      select 1 from public.dcds_creator_eligibility e
      where e.user_id = v_product.creator_user_id
        and e.age_band = '18_plus' and e.eligibility_status = 'approved'
    ) then
      raise exception 'The creator must retain approved adult eligibility before publication.' using errcode = '42501';
    end if;
    if v_product.ownership_attested is not true
       or v_product.price_amount <= 0
       or v_product.currency not in ('NGN','USD','GBP','EUR')
       or char_length(btrim(v_product.license_terms)) < 20
       or char_length(btrim(v_product.refund_terms)) < 30
       or not exists (
          select 1
          from public.dcds_creator_product_assets a
          join storage.objects o
            on o.bucket_id = 'dcds-creator-product-files'
           and o.name = a.storage_path
          where a.product_id = p_product_id
       ) then
      raise exception 'The product is missing a required ownership, licence, refund or source-file check.' using errcode = '23514';
    end if;
  end if;

  update public.dcds_creator_products
     set moderation_status = v_target_status,
         creator_feedback = v_message,
         published_at = case when p_action = 'publish' then pg_catalog.now()
                             when p_action = 'archive' then null
                             else published_at end,
         updated_at = pg_catalog.now()
   where id = p_product_id;

  insert into public.dcds_creator_product_review_events(
    product_id, reviewer_user_id, action, creator_message, internal_note
  )
  values (
    p_product_id, (select auth.uid()), v_target_status, v_message, v_internal
  );

  return pg_catalog.jsonb_build_object('success', true, 'product_id', p_product_id, 'status', v_target_status);
end;
$$;

revoke all on function private.dcds_admin_review_creator_product(uuid,text,text,text) from public, anon;
grant execute on function private.dcds_admin_review_creator_product(uuid,text,text,text) to authenticated;

create or replace function public.dcds_admin_review_creator_product(
  p_product_id uuid,
  p_action text,
  p_creator_message text default null,
  p_internal_note text default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.dcds_admin_review_creator_product(p_product_id,p_action,p_creator_message,p_internal_note);
$$;

revoke all on function public.dcds_admin_review_creator_product(uuid,text,text,text) from public, anon;
grant execute on function public.dcds_admin_review_creator_product(uuid,text,text,text) to authenticated;

-- Narrow creator read function avoids granting students access to creator identity UUIDs.
create or replace function private.dcds_creator_my_products()
returns table (
  id uuid, creator_display_name text, title text, slug text, short_description text,
  description text, category text, product_type text, price_amount numeric, currency text,
  preview_url text, license_type text, license_terms text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to view your creator products.' using errcode = '28000';
  end if;
  return query
  select p.id,p.creator_display_name,p.title,p.slug,p.short_description,p.description,
         p.category,p.product_type,p.price_amount,p.currency,p.preview_url,p.license_type,
         p.license_terms,p.refund_terms,p.moderation_status,p.creator_feedback,p.published_at,
         p.created_at,p.updated_at
  from public.dcds_creator_products p
  where p.creator_user_id=(select auth.uid())
  order by p.updated_at desc;
end;
$$;
revoke all on function private.dcds_creator_my_products() from public, anon, authenticated;
grant execute on function private.dcds_creator_my_products() to authenticated;
create or replace function public.dcds_creator_my_products()
returns table (
  id uuid, creator_display_name text, title text, slug text, short_description text,
  description text, category text, product_type text, price_amount numeric, currency text,
  preview_url text, license_type text, license_terms text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $ select * from private.dcds_creator_my_products(); $;
revoke all on function public.dcds_creator_my_products() from public, anon;
grant execute on function public.dcds_creator_my_products() to authenticated;

-- Admin queue returns private review fields only after a server-side admin check.
create or replace function private.dcds_admin_list_creator_products()
returns table (
  id uuid, creator_user_id uuid, creator_display_name text, title text, slug text,
  short_description text, description text, category text, product_type text,
  price_amount numeric, currency text, preview_url text, license_type text, license_terms text,
  ownership_attested boolean, ownership_statement text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (select public.is_dcds_admin()) then
    raise exception 'Registered DCDS administrator access is required.' using errcode = '42501';
  end if;
  return query
  select p.id,p.creator_user_id,p.creator_display_name,p.title,p.slug,p.short_description,
         p.description,p.category,p.product_type,p.price_amount,p.currency,p.preview_url,
         p.license_type,p.license_terms,p.ownership_attested,p.ownership_statement,p.refund_terms,
         p.moderation_status,p.creator_feedback,p.published_at,p.created_at,p.updated_at
  from public.dcds_creator_products p
  order by p.created_at desc;
end;
$$;
revoke all on function private.dcds_admin_list_creator_products() from public, anon, authenticated;
grant execute on function private.dcds_admin_list_creator_products() to authenticated;
create or replace function public.dcds_admin_list_creator_products()
returns table (
  id uuid, creator_user_id uuid, creator_display_name text, title text, slug text,
  short_description text, description text, category text, product_type text,
  price_amount numeric, currency text, preview_url text, license_type text, license_terms text,
  ownership_attested boolean, ownership_statement text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $ select * from private.dcds_admin_list_creator_products(); $;
revoke all on function public.dcds_admin_list_creator_products() from public, anon;
grant execute on function public.dcds_admin_list_creator_products() to authenticated;

create or replace view public.dcds_creator_public_products
with (security_invoker = true)
as
select
  id, slug, creator_display_name, title, short_description, description, category,
  product_type, price_amount, currency, preview_url, license_type, license_terms,
  refund_terms, published_at
from public.dcds_creator_products
where moderation_status = 'published';

grant select on public.dcds_creator_public_products to anon, authenticated;

-- Future commerce records are isolated from course orders and the existing 60/40 affiliate programme.
-- No browser role can create a paid order, write a ledger event, or request/release a creator payout.
create table if not exists public.dcds_creator_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_user_id uuid not null references auth.users(id) on delete restrict,
  tx_ref text not null unique,
  provider_transaction_id text unique,
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  gross_total numeric(14,2) not null check (gross_total > 0),
  platform_fee_total numeric(14,2) not null default 0 check (platform_fee_total >= 0),
  affiliate_commission_total numeric(14,2) not null default 0 check (affiliate_commission_total >= 0),
  creator_net_total numeric(14,2) not null default 0 check (creator_net_total >= 0),
  status text not null default 'pending'
    check (status in ('pending','paid','failed','refunded','reversed','cancelled')),
  payment_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    platform_fee_total + affiliate_commission_total + creator_net_total <= gross_total
  )
);

create table if not exists public.dcds_creator_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.dcds_creator_orders(id) on delete restrict,
  product_id uuid references public.dcds_creator_products(id) on delete set null,
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  title_snapshot text not null,
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  gross_amount numeric(14,2) not null check (gross_amount > 0),
  platform_fee_amount numeric(14,2) not null default 0 check (platform_fee_amount >= 0),
  affiliate_commission_amount numeric(14,2) not null default 0 check (affiliate_commission_amount >= 0),
  creator_net_amount numeric(14,2) not null default 0 check (creator_net_amount >= 0),
  created_at timestamptz not null default now(),
  check (platform_fee_amount + affiliate_commission_amount + creator_net_amount <= gross_amount)
);

create index if not exists dcds_creator_order_items_creator_idx
  on public.dcds_creator_order_items(creator_user_id, created_at desc);

create table if not exists public.dcds_creator_ledger_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.dcds_creator_orders(id) on delete restrict,
  order_item_id uuid references public.dcds_creator_order_items(id) on delete restrict,
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null check (event_type in (
    'sale_gross','platform_fee','affiliate_commission','creator_credit',
    'refund_debit','payout_debit','payout_reversal'
  )),
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  amount numeric(14,2) not null check (amount > 0),
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists dcds_creator_ledger_creator_time_idx
  on public.dcds_creator_ledger_events(creator_user_id, created_at desc);
create index if not exists dcds_creator_ledger_order_idx
  on public.dcds_creator_ledger_events(order_id, created_at);

create table if not exists public.dcds_creator_payout_requests (
  id uuid primary key default gen_random_uuid(),
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  status text not null default 'blocked'
    check (status in ('blocked','requested','under_review','approved','paid','rejected','reversed')),
  provider_reference text unique,
  requested_at timestamptz,
  processed_at timestamptz,
  admin_note text check (admin_note is null or char_length(admin_note) <= 1500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dcds_creator_payout_requests_creator_idx
  on public.dcds_creator_payout_requests(creator_user_id, created_at desc);

alter table public.dcds_creator_orders enable row level security;
alter table public.dcds_creator_order_items enable row level security;
alter table public.dcds_creator_ledger_events enable row level security;
alter table public.dcds_creator_payout_requests enable row level security;

revoke all on public.dcds_creator_orders from public, anon, authenticated;
revoke all on public.dcds_creator_order_items from public, anon, authenticated;
revoke all on public.dcds_creator_ledger_events from public, anon, authenticated;
revoke all on public.dcds_creator_payout_requests from public, anon, authenticated;
grant all on public.dcds_creator_orders to service_role;
grant all on public.dcds_creator_order_items to service_role;
grant all on public.dcds_creator_ledger_events to service_role;
grant all on public.dcds_creator_payout_requests to service_role;

create or replace function private.dcds_reject_creator_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Creator commerce ledger events are append-only.' using errcode = '55000';
end;
$$;

drop trigger if exists dcds_creator_ledger_append_only on public.dcds_creator_ledger_events;
create trigger dcds_creator_ledger_append_only
before update or delete on public.dcds_creator_ledger_events
for each row execute function private.dcds_reject_creator_ledger_mutation();

comment on table public.dcds_creator_products is
  'Creator-submitted digital products. Only published, moderated fields are exposed through dcds_creator_public_products.';
comment on table public.dcds_creator_product_assets is
  'Private source-file metadata. Files remain visible only to the owner and DCDS administrators; buyers cannot download them in this release.';
comment on table public.dcds_creator_product_review_events is
  'Admin-only audit history for creator product moderation, including private internal review notes.';
comment on table public.dcds_creator_orders is
  'Separate creator-commerce payment records; checkout is disabled until reconciliation and release controls are approved.';
comment on table public.dcds_creator_order_items is
  'Immutable-style line snapshots separating gross price, DCDS platform fee, future affiliate commission and creator net value.';
comment on table public.dcds_creator_ledger_events is
  'Append-only, idempotent creator commerce accounting events. Not mixed with course or affiliate ledgers.';
comment on table public.dcds_creator_payout_requests is
  'Reserved creator payout workflow. Creator payouts are disabled and no client role can create or approve a request.';


    and (select private.dcds_creator_can_manage_product_file(((storage.foldername(name))[2])::uuid))
  );

drop policy if exists "Creators and admins read private creator product files" on storage.objects;
create policy "Creators and admins read private creator product files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'dcds-creator-product-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_dcds_admin())
    )
  );

drop policy if exists "Creators and admins remove private creator product files" on storage.objects;
create policy "Creators and admins remove private creator product files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'dcds-creator-product-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_dcds_admin())
    )
  );

create table if not exists public.dcds_creator_product_review_events (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.dcds_creator_products(id) on delete cascade,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('submitted','reviewing','changes_requested','published','rejected','archived')),
  creator_message text check (creator_message is null or char_length(creator_message) <= 1500),
  internal_note text check (internal_note is null or char_length(internal_note) <= 3000),
  created_at timestamptz not null default now()
);

alter table public.dcds_creator_product_review_events enable row level security;
revoke all on public.dcds_creator_product_review_events from public, anon, authenticated;
grant select on public.dcds_creator_product_review_events to authenticated;

drop policy if exists "Only DCDS admins view creator product review audit" on public.dcds_creator_product_review_events;
create policy "Only DCDS admins view creator product review audit"
  on public.dcds_creator_product_review_events for select to authenticated
  using ((select public.is_dcds_admin()));

create or replace function private.dcds_creator_touch_product()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists dcds_creator_products_touch_updated_at on public.dcds_creator_products;
create trigger dcds_creator_products_touch_updated_at
before update on public.dcds_creator_products
for each row execute function private.dcds_creator_touch_product();

create or replace function private.dcds_submit_creator_product(p_product_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.dcds_creator_products%rowtype;
  v_asset_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to submit a creator product.' using errcode = '28000';
  end if;

  select * into v_product
  from public.dcds_creator_products
  where id = p_product_id and creator_user_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'Creator product was not found.' using errcode = 'P0002';
  end if;

  if v_product.moderation_status not in ('draft','changes_requested') then
    raise exception 'Only a draft or returned product can be submitted.' using errcode = '55000';
  end if;

  if not exists (
    select 1 from public.dcds_creator_commerce_controls c
    join public.dcds_creator_eligibility e on e.user_id = (select auth.uid())
    where c.singleton_id = true and c.marketplace_enabled and c.creator_submissions_enabled
      and e.age_band = '18_plus' and e.eligibility_status = 'approved'
  ) then
    raise exception 'Creator submissions are available only to DCDS-approved adult creators in this release.' using errcode = '42501';
  end if;

  if v_product.ownership_attested is not true
     or char_length(btrim(v_product.ownership_statement)) < 30
     or char_length(btrim(v_product.license_terms)) < 20
     or char_length(btrim(v_product.refund_terms)) < 30 then
    raise exception 'Complete the ownership, licence and refund declarations before submitting.' using errcode = '23514';
  end if;

  select count(*) into v_asset_count
  from public.dcds_creator_product_assets a
  join storage.objects o
    on o.bucket_id = 'dcds-creator-product-files'
   and o.name = a.storage_path
  where a.product_id = p_product_id
    and a.creator_user_id = (select auth.uid());

  if v_asset_count <> 1 then
    raise exception 'Upload one original product file before submitting.' using errcode = '23514';
  end if;

  update public.dcds_creator_products
     set moderation_status = 'submitted',
         creator_feedback = null,
         updated_at = pg_catalog.now()
   where id = p_product_id;

  return pg_catalog.jsonb_build_object('success', true, 'product_id', p_product_id, 'status', 'submitted');
end;
$$;

revoke all on function private.dcds_submit_creator_product(uuid) from public, anon;
grant execute on function private.dcds_submit_creator_product(uuid) to authenticated;

create or replace function public.dcds_submit_creator_product(p_product_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.dcds_submit_creator_product(p_product_id);
$$;

revoke all on function public.dcds_submit_creator_product(uuid) from public, anon;
grant execute on function public.dcds_submit_creator_product(uuid) to authenticated;

create or replace function private.dcds_admin_review_creator_product(
  p_product_id uuid,
  p_action text,
  p_creator_message text default null,
  p_internal_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.dcds_creator_products%rowtype;
  v_target_status text;
  v_message text := nullif(pg_catalog.btrim(coalesce(p_creator_message,'')),'');
  v_internal text := nullif(pg_catalog.btrim(coalesce(p_internal_note,'')),'');
begin
  if (select auth.uid()) is null or not (select public.is_dcds_admin()) then
    raise exception 'Registered DCDS administrator access is required.' using errcode = '42501';
  end if;

  v_target_status := case p_action
    when 'request_changes' then 'changes_requested'
    when 'publish' then 'published'
    when 'reject' then 'rejected'
    when 'archive' then 'archived'
    when 'start_review' then 'reviewing'
    else null
  end;

  if v_target_status is null then
    raise exception 'Unsupported creator product review action.' using errcode = '22023';
  end if;

  select * into v_product
  from public.dcds_creator_products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'Creator product was not found.' using errcode = 'P0002';
  end if;

  if p_action in ('request_changes','reject') and (v_message is null or char_length(v_message) < 15) then
    raise exception 'Provide a clear creator-facing explanation before returning or rejecting a product.' using errcode = '22023';
  end if;

  if p_action = 'publish' then
    if v_product.moderation_status not in ('submitted','reviewing') then
      raise exception 'Only a submitted product can be published.' using errcode = '55000';
    end if;
    if not exists (
      select 1 from public.dcds_creator_eligibility e
      where e.user_id = v_product.creator_user_id
        and e.age_band = '18_plus' and e.eligibility_status = 'approved'
    ) then
      raise exception 'The creator must retain approved adult eligibility before publication.' using errcode = '42501';
    end if;
    if v_product.ownership_attested is not true
       or v_product.price_amount <= 0
       or v_product.currency not in ('NGN','USD','GBP','EUR')
       or char_length(btrim(v_product.license_terms)) < 20
       or char_length(btrim(v_product.refund_terms)) < 30
       or not exists (
          select 1
          from public.dcds_creator_product_assets a
          join storage.objects o
            on o.bucket_id = 'dcds-creator-product-files'
           and o.name = a.storage_path
          where a.product_id = p_product_id
       ) then
      raise exception 'The product is missing a required ownership, licence, refund or source-file check.' using errcode = '23514';
    end if;
  end if;

  update public.dcds_creator_products
     set moderation_status = v_target_status,
         creator_feedback = v_message,
         published_at = case when p_action = 'publish' then pg_catalog.now()
                             when p_action = 'archive' then null
                             else published_at end,
         updated_at = pg_catalog.now()
   where id = p_product_id;

  insert into public.dcds_creator_product_review_events(
    product_id, reviewer_user_id, action, creator_message, internal_note
  )
  values (
    p_product_id, (select auth.uid()), v_target_status, v_message, v_internal
  );

  return pg_catalog.jsonb_build_object('success', true, 'product_id', p_product_id, 'status', v_target_status);
end;
$$;

revoke all on function private.dcds_admin_review_creator_product(uuid,text,text,text) from public, anon;
grant execute on function private.dcds_admin_review_creator_product(uuid,text,text,text) to authenticated;

create or replace function public.dcds_admin_review_creator_product(
  p_product_id uuid,
  p_action text,
  p_creator_message text default null,
  p_internal_note text default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.dcds_admin_review_creator_product(p_product_id,p_action,p_creator_message,p_internal_note);
$$;

revoke all on function public.dcds_admin_review_creator_product(uuid,text,text,text) from public, anon;
grant execute on function public.dcds_admin_review_creator_product(uuid,text,text,text) to authenticated;

-- Narrow creator read function avoids granting students access to creator identity UUIDs.
create or replace function private.dcds_creator_my_products()
returns table (
  id uuid, creator_display_name text, title text, slug text, short_description text,
  description text, category text, product_type text, price_amount numeric, currency text,
  preview_url text, license_type text, license_terms text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to view your creator products.' using errcode = '28000';
  end if;
  return query
  select p.id,p.creator_display_name,p.title,p.slug,p.short_description,p.description,
         p.category,p.product_type,p.price_amount,p.currency,p.preview_url,p.license_type,
         p.license_terms,p.refund_terms,p.moderation_status,p.creator_feedback,p.published_at,
         p.created_at,p.updated_at
  from public.dcds_creator_products p
  where p.creator_user_id=(select auth.uid())
  order by p.updated_at desc;
end;
$$;
revoke all on function private.dcds_creator_my_products() from public, anon, authenticated;
grant execute on function private.dcds_creator_my_products() to authenticated;
create or replace function public.dcds_creator_my_products()
returns table (
  id uuid, creator_display_name text, title text, slug text, short_description text,
  description text, category text, product_type text, price_amount numeric, currency text,
  preview_url text, license_type text, license_terms text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $ select * from private.dcds_creator_my_products(); $;
revoke all on function public.dcds_creator_my_products() from public, anon;
grant execute on function public.dcds_creator_my_products() to authenticated;

-- Admin queue returns private review fields only after a server-side admin check.
create or replace function private.dcds_admin_list_creator_products()
returns table (
  id uuid, creator_user_id uuid, creator_display_name text, title text, slug text,
  short_description text, description text, category text, product_type text,
  price_amount numeric, currency text, preview_url text, license_type text, license_terms text,
  ownership_attested boolean, ownership_statement text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (select public.is_dcds_admin()) then
    raise exception 'Registered DCDS administrator access is required.' using errcode = '42501';
  end if;
  return query
  select p.id,p.creator_user_id,p.creator_display_name,p.title,p.slug,p.short_description,
         p.description,p.category,p.product_type,p.price_amount,p.currency,p.preview_url,
         p.license_type,p.license_terms,p.ownership_attested,p.ownership_statement,p.refund_terms,
         p.moderation_status,p.creator_feedback,p.published_at,p.created_at,p.updated_at
  from public.dcds_creator_products p
  order by p.created_at desc;
end;
$$;
revoke all on function private.dcds_admin_list_creator_products() from public, anon, authenticated;
grant execute on function private.dcds_admin_list_creator_products() to authenticated;
create or replace function public.dcds_admin_list_creator_products()
returns table (
  id uuid, creator_user_id uuid, creator_display_name text, title text, slug text,
  short_description text, description text, category text, product_type text,
  price_amount numeric, currency text, preview_url text, license_type text, license_terms text,
  ownership_attested boolean, ownership_statement text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $ select * from private.dcds_admin_list_creator_products(); $;
revoke all on function public.dcds_admin_list_creator_products() from public, anon;
grant execute on function public.dcds_admin_list_creator_products() to authenticated;

create or replace view public.dcds_creator_public_products
with (security_invoker = true)
as
select
  id, slug, creator_display_name, title, short_description, description, category,
  product_type, price_amount, currency, preview_url, license_type, license_terms,
  refund_terms, published_at
from public.dcds_creator_products
where moderation_status = 'published';

grant select on public.dcds_creator_public_products to anon, authenticated;

-- Future commerce records are isolated from course orders and the existing 60/40 affiliate programme.
-- No browser role can create a paid order, write a ledger event, or request/release a creator payout.
create table if not exists public.dcds_creator_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_user_id uuid not null references auth.users(id) on delete restrict,
  tx_ref text not null unique,
  provider_transaction_id text unique,
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  gross_total numeric(14,2) not null check (gross_total > 0),
  platform_fee_total numeric(14,2) not null default 0 check (platform_fee_total >= 0),
  affiliate_commission_total numeric(14,2) not null default 0 check (affiliate_commission_total >= 0),
  creator_net_total numeric(14,2) not null default 0 check (creator_net_total >= 0),
  status text not null default 'pending'
    check (status in ('pending','paid','failed','refunded','reversed','cancelled')),
  payment_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    platform_fee_total + affiliate_commission_total + creator_net_total <= gross_total
  )
);

create table if not exists public.dcds_creator_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.dcds_creator_orders(id) on delete restrict,
  product_id uuid references public.dcds_creator_products(id) on delete set null,
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  title_snapshot text not null,
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  gross_amount numeric(14,2) not null check (gross_amount > 0),
  platform_fee_amount numeric(14,2) not null default 0 check (platform_fee_amount >= 0),
  affiliate_commission_amount numeric(14,2) not null default 0 check (affiliate_commission_amount >= 0),
  creator_net_amount numeric(14,2) not null default 0 check (creator_net_amount >= 0),
  created_at timestamptz not null default now(),
  check (platform_fee_amount + affiliate_commission_amount + creator_net_amount <= gross_amount)
);

create index if not exists dcds_creator_order_items_creator_idx
  on public.dcds_creator_order_items(creator_user_id, created_at desc);

create table if not exists public.dcds_creator_ledger_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.dcds_creator_orders(id) on delete restrict,
  order_item_id uuid references public.dcds_creator_order_items(id) on delete restrict,
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null check (event_type in (
    'sale_gross','platform_fee','affiliate_commission','creator_credit',
    'refund_debit','payout_debit','payout_reversal'
  )),
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  amount numeric(14,2) not null check (amount > 0),
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists dcds_creator_ledger_creator_time_idx
  on public.dcds_creator_ledger_events(creator_user_id, created_at desc);
create index if not exists dcds_creator_ledger_order_idx
  on public.dcds_creator_ledger_events(order_id, created_at);

create table if not exists public.dcds_creator_payout_requests (
  id uuid primary key default gen_random_uuid(),
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  status text not null default 'blocked'
    check (status in ('blocked','requested','under_review','approved','paid','rejected','reversed')),
  provider_reference text unique,
  requested_at timestamptz,
  processed_at timestamptz,
  admin_note text check (admin_note is null or char_length(admin_note) <= 1500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dcds_creator_payout_requests_creator_idx
  on public.dcds_creator_payout_requests(creator_user_id, created_at desc);

alter table public.dcds_creator_orders enable row level security;
alter table public.dcds_creator_order_items enable row level security;
alter table public.dcds_creator_ledger_events enable row level security;
alter table public.dcds_creator_payout_requests enable row level security;

revoke all on public.dcds_creator_orders from public, anon, authenticated;
revoke all on public.dcds_creator_order_items from public, anon, authenticated;
revoke all on public.dcds_creator_ledger_events from public, anon, authenticated;
revoke all on public.dcds_creator_payout_requests from public, anon, authenticated;
grant all on public.dcds_creator_orders to service_role;
grant all on public.dcds_creator_order_items to service_role;
grant all on public.dcds_creator_ledger_events to service_role;
grant all on public.dcds_creator_payout_requests to service_role;

create or replace function private.dcds_reject_creator_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Creator commerce ledger events are append-only.' using errcode = '55000';
end;
$$;

drop trigger if exists dcds_creator_ledger_append_only on public.dcds_creator_ledger_events;
create trigger dcds_creator_ledger_append_only
before update or delete on public.dcds_creator_ledger_events
for each row execute function private.dcds_reject_creator_ledger_mutation();

comment on table public.dcds_creator_products is
  'Creator-submitted digital products. Only published, moderated fields are exposed through dcds_creator_public_products.';
comment on table public.dcds_creator_product_assets is
  'Private source-file metadata. Files remain visible only to the owner and DCDS administrators; buyers cannot download them in this release.';
comment on table public.dcds_creator_product_review_events is
  'Admin-only audit history for creator product moderation, including private internal review notes.';
comment on table public.dcds_creator_orders is
  'Separate creator-commerce payment records; checkout is disabled until reconciliation and release controls are approved.';
comment on table public.dcds_creator_order_items is
  'Immutable-style line snapshots separating gross price, DCDS platform fee, future affiliate commission and creator net value.';
comment on table public.dcds_creator_ledger_events is
  'Append-only, idempotent creator commerce accounting events. Not mixed with course or affiliate ledgers.';
comment on table public.dcds_creator_payout_requests is
  'Reserved creator payout workflow. Creator payouts are disabled and no client role can create or approve a request.';


        and (select private.dcds_creator_can_manage_product_file(((storage.foldername(name))[2])::uuid))
      )
    )
  );

create table if not exists public.dcds_creator_product_review_events (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.dcds_creator_products(id) on delete cascade,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('submitted','reviewing','changes_requested','published','rejected','archived')),
  creator_message text check (creator_message is null or char_length(creator_message) <= 1500),
  internal_note text check (internal_note is null or char_length(internal_note) <= 3000),
  created_at timestamptz not null default now()
);

alter table public.dcds_creator_product_review_events enable row level security;
revoke all on public.dcds_creator_product_review_events from public, anon, authenticated;
grant select on public.dcds_creator_product_review_events to authenticated;

drop policy if exists "Only DCDS admins view creator product review audit" on public.dcds_creator_product_review_events;
create policy "Only DCDS admins view creator product review audit"
  on public.dcds_creator_product_review_events for select to authenticated
  using ((select public.is_dcds_admin()));

create or replace function private.dcds_creator_touch_product()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists dcds_creator_products_touch_updated_at on public.dcds_creator_products;
create trigger dcds_creator_products_touch_updated_at
before update on public.dcds_creator_products
for each row execute function private.dcds_creator_touch_product();

create or replace function private.dcds_submit_creator_product(p_product_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.dcds_creator_products%rowtype;
  v_asset_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to submit a creator product.' using errcode = '28000';
  end if;

  select * into v_product
  from public.dcds_creator_products
  where id = p_product_id and creator_user_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'Creator product was not found.' using errcode = 'P0002';
  end if;

  if v_product.moderation_status not in ('draft','changes_requested') then
    raise exception 'Only a draft or returned product can be submitted.' using errcode = '55000';
  end if;

  if not exists (
    select 1 from public.dcds_creator_commerce_controls c
    join public.dcds_creator_eligibility e on e.user_id = (select auth.uid())
    where c.singleton_id = true and c.marketplace_enabled and c.creator_submissions_enabled
      and e.age_band = '18_plus' and e.eligibility_status = 'approved'
  ) then
    raise exception 'Creator submissions are available only to DCDS-approved adult creators in this release.' using errcode = '42501';
  end if;

  if v_product.ownership_attested is not true
     or char_length(btrim(v_product.ownership_statement)) < 30
     or char_length(btrim(v_product.license_terms)) < 20
     or char_length(btrim(v_product.refund_terms)) < 30 then
    raise exception 'Complete the ownership, licence and refund declarations before submitting.' using errcode = '23514';
  end if;

  select count(*) into v_asset_count
  from public.dcds_creator_product_assets a
  join storage.objects o
    on o.bucket_id = 'dcds-creator-product-files'
   and o.name = a.storage_path
  where a.product_id = p_product_id
    and a.creator_user_id = (select auth.uid());

  if v_asset_count <> 1 then
    raise exception 'Upload one original product file before submitting.' using errcode = '23514';
  end if;

  update public.dcds_creator_products
     set moderation_status = 'submitted',
         creator_feedback = null,
         updated_at = pg_catalog.now()
   where id = p_product_id;

  return pg_catalog.jsonb_build_object('success', true, 'product_id', p_product_id, 'status', 'submitted');
end;
$$;

revoke all on function private.dcds_submit_creator_product(uuid) from public, anon;
grant execute on function private.dcds_submit_creator_product(uuid) to authenticated;

create or replace function public.dcds_submit_creator_product(p_product_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.dcds_submit_creator_product(p_product_id);
$$;

revoke all on function public.dcds_submit_creator_product(uuid) from public, anon;
grant execute on function public.dcds_submit_creator_product(uuid) to authenticated;

create or replace function private.dcds_admin_review_creator_product(
  p_product_id uuid,
  p_action text,
  p_creator_message text default null,
  p_internal_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.dcds_creator_products%rowtype;
  v_target_status text;
  v_message text := nullif(pg_catalog.btrim(coalesce(p_creator_message,'')),'');
  v_internal text := nullif(pg_catalog.btrim(coalesce(p_internal_note,'')),'');
begin
  if (select auth.uid()) is null or not (select public.is_dcds_admin()) then
    raise exception 'Registered DCDS administrator access is required.' using errcode = '42501';
  end if;

  v_target_status := case p_action
    when 'request_changes' then 'changes_requested'
    when 'publish' then 'published'
    when 'reject' then 'rejected'
    when 'archive' then 'archived'
    when 'start_review' then 'reviewing'
    else null
  end;

  if v_target_status is null then
    raise exception 'Unsupported creator product review action.' using errcode = '22023';
  end if;

  select * into v_product
  from public.dcds_creator_products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'Creator product was not found.' using errcode = 'P0002';
  end if;

  if p_action in ('request_changes','reject') and (v_message is null or char_length(v_message) < 15) then
    raise exception 'Provide a clear creator-facing explanation before returning or rejecting a product.' using errcode = '22023';
  end if;

  if p_action = 'publish' then
    if v_product.moderation_status not in ('submitted','reviewing') then
      raise exception 'Only a submitted product can be published.' using errcode = '55000';
    end if;
    if not exists (
      select 1 from public.dcds_creator_eligibility e
      where e.user_id = v_product.creator_user_id
        and e.age_band = '18_plus' and e.eligibility_status = 'approved'
    ) then
      raise exception 'The creator must retain approved adult eligibility before publication.' using errcode = '42501';
    end if;
    if v_product.ownership_attested is not true
       or v_product.price_amount <= 0
       or v_product.currency not in ('NGN','USD','GBP','EUR')
       or char_length(btrim(v_product.license_terms)) < 20
       or char_length(btrim(v_product.refund_terms)) < 30
       or not exists (
          select 1
          from public.dcds_creator_product_assets a
          join storage.objects o
            on o.bucket_id = 'dcds-creator-product-files'
           and o.name = a.storage_path
          where a.product_id = p_product_id
       ) then
      raise exception 'The product is missing a required ownership, licence, refund or source-file check.' using errcode = '23514';
    end if;
  end if;

  update public.dcds_creator_products
     set moderation_status = v_target_status,
         creator_feedback = v_message,
         published_at = case when p_action = 'publish' then pg_catalog.now()
                             when p_action = 'archive' then null
                             else published_at end,
         updated_at = pg_catalog.now()
   where id = p_product_id;

  insert into public.dcds_creator_product_review_events(
    product_id, reviewer_user_id, action, creator_message, internal_note
  )
  values (
    p_product_id, (select auth.uid()), v_target_status, v_message, v_internal
  );

  return pg_catalog.jsonb_build_object('success', true, 'product_id', p_product_id, 'status', v_target_status);
end;
$$;

revoke all on function private.dcds_admin_review_creator_product(uuid,text,text,text) from public, anon;
grant execute on function private.dcds_admin_review_creator_product(uuid,text,text,text) to authenticated;

create or replace function public.dcds_admin_review_creator_product(
  p_product_id uuid,
  p_action text,
  p_creator_message text default null,
  p_internal_note text default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.dcds_admin_review_creator_product(p_product_id,p_action,p_creator_message,p_internal_note);
$$;

revoke all on function public.dcds_admin_review_creator_product(uuid,text,text,text) from public, anon;
grant execute on function public.dcds_admin_review_creator_product(uuid,text,text,text) to authenticated;

-- Narrow creator read function avoids granting students access to creator identity UUIDs.
create or replace function private.dcds_creator_my_products()
returns table (
  id uuid, creator_display_name text, title text, slug text, short_description text,
  description text, category text, product_type text, price_amount numeric, currency text,
  preview_url text, license_type text, license_terms text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to view your creator products.' using errcode = '28000';
  end if;
  return query
  select p.id,p.creator_display_name,p.title,p.slug,p.short_description,p.description,
         p.category,p.product_type,p.price_amount,p.currency,p.preview_url,p.license_type,
         p.license_terms,p.refund_terms,p.moderation_status,p.creator_feedback,p.published_at,
         p.created_at,p.updated_at
  from public.dcds_creator_products p
  where p.creator_user_id=(select auth.uid())
  order by p.updated_at desc;
end;
$$;
revoke all on function private.dcds_creator_my_products() from public, anon, authenticated;
grant execute on function private.dcds_creator_my_products() to authenticated;
create or replace function public.dcds_creator_my_products()
returns table (
  id uuid, creator_display_name text, title text, slug text, short_description text,
  description text, category text, product_type text, price_amount numeric, currency text,
  preview_url text, license_type text, license_terms text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $ select * from private.dcds_creator_my_products(); $;
revoke all on function public.dcds_creator_my_products() from public, anon;
grant execute on function public.dcds_creator_my_products() to authenticated;

-- Admin queue returns private review fields only after a server-side admin check.
create or replace function private.dcds_admin_list_creator_products()
returns table (
  id uuid, creator_user_id uuid, creator_display_name text, title text, slug text,
  short_description text, description text, category text, product_type text,
  price_amount numeric, currency text, preview_url text, license_type text, license_terms text,
  ownership_attested boolean, ownership_statement text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (select public.is_dcds_admin()) then
    raise exception 'Registered DCDS administrator access is required.' using errcode = '42501';
  end if;
  return query
  select p.id,p.creator_user_id,p.creator_display_name,p.title,p.slug,p.short_description,
         p.description,p.category,p.product_type,p.price_amount,p.currency,p.preview_url,
         p.license_type,p.license_terms,p.ownership_attested,p.ownership_statement,p.refund_terms,
         p.moderation_status,p.creator_feedback,p.published_at,p.created_at,p.updated_at
  from public.dcds_creator_products p
  order by p.created_at desc;
end;
$$;
revoke all on function private.dcds_admin_list_creator_products() from public, anon, authenticated;
grant execute on function private.dcds_admin_list_creator_products() to authenticated;
create or replace function public.dcds_admin_list_creator_products()
returns table (
  id uuid, creator_user_id uuid, creator_display_name text, title text, slug text,
  short_description text, description text, category text, product_type text,
  price_amount numeric, currency text, preview_url text, license_type text, license_terms text,
  ownership_attested boolean, ownership_statement text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $ select * from private.dcds_admin_list_creator_products(); $;
revoke all on function public.dcds_admin_list_creator_products() from public, anon;
grant execute on function public.dcds_admin_list_creator_products() to authenticated;

create or replace view public.dcds_creator_public_products
with (security_invoker = true)
as
select
  id, slug, creator_display_name, title, short_description, description, category,
  product_type, price_amount, currency, preview_url, license_type, license_terms,
  refund_terms, published_at
from public.dcds_creator_products
where moderation_status = 'published';

grant select on public.dcds_creator_public_products to anon, authenticated;

-- Future commerce records are isolated from course orders and the existing 60/40 affiliate programme.
-- No browser role can create a paid order, write a ledger event, or request/release a creator payout.
create table if not exists public.dcds_creator_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_user_id uuid not null references auth.users(id) on delete restrict,
  tx_ref text not null unique,
  provider_transaction_id text unique,
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  gross_total numeric(14,2) not null check (gross_total > 0),
  platform_fee_total numeric(14,2) not null default 0 check (platform_fee_total >= 0),
  affiliate_commission_total numeric(14,2) not null default 0 check (affiliate_commission_total >= 0),
  creator_net_total numeric(14,2) not null default 0 check (creator_net_total >= 0),
  status text not null default 'pending'
    check (status in ('pending','paid','failed','refunded','reversed','cancelled')),
  payment_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    platform_fee_total + affiliate_commission_total + creator_net_total <= gross_total
  )
);

create table if not exists public.dcds_creator_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.dcds_creator_orders(id) on delete restrict,
  product_id uuid references public.dcds_creator_products(id) on delete set null,
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  title_snapshot text not null,
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  gross_amount numeric(14,2) not null check (gross_amount > 0),
  platform_fee_amount numeric(14,2) not null default 0 check (platform_fee_amount >= 0),
  affiliate_commission_amount numeric(14,2) not null default 0 check (affiliate_commission_amount >= 0),
  creator_net_amount numeric(14,2) not null default 0 check (creator_net_amount >= 0),
  created_at timestamptz not null default now(),
  check (platform_fee_amount + affiliate_commission_amount + creator_net_amount <= gross_amount)
);

create index if not exists dcds_creator_order_items_creator_idx
  on public.dcds_creator_order_items(creator_user_id, created_at desc);

create table if not exists public.dcds_creator_ledger_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.dcds_creator_orders(id) on delete restrict,
  order_item_id uuid references public.dcds_creator_order_items(id) on delete restrict,
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null check (event_type in (
    'sale_gross','platform_fee','affiliate_commission','creator_credit',
    'refund_debit','payout_debit','payout_reversal'
  )),
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  amount numeric(14,2) not null check (amount > 0),
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists dcds_creator_ledger_creator_time_idx
  on public.dcds_creator_ledger_events(creator_user_id, created_at desc);
create index if not exists dcds_creator_ledger_order_idx
  on public.dcds_creator_ledger_events(order_id, created_at);

create table if not exists public.dcds_creator_payout_requests (
  id uuid primary key default gen_random_uuid(),
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  status text not null default 'blocked'
    check (status in ('blocked','requested','under_review','approved','paid','rejected','reversed')),
  provider_reference text unique,
  requested_at timestamptz,
  processed_at timestamptz,
  admin_note text check (admin_note is null or char_length(admin_note) <= 1500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dcds_creator_payout_requests_creator_idx
  on public.dcds_creator_payout_requests(creator_user_id, created_at desc);

alter table public.dcds_creator_orders enable row level security;
alter table public.dcds_creator_order_items enable row level security;
alter table public.dcds_creator_ledger_events enable row level security;
alter table public.dcds_creator_payout_requests enable row level security;

revoke all on public.dcds_creator_orders from public, anon, authenticated;
revoke all on public.dcds_creator_order_items from public, anon, authenticated;
revoke all on public.dcds_creator_ledger_events from public, anon, authenticated;
revoke all on public.dcds_creator_payout_requests from public, anon, authenticated;
grant all on public.dcds_creator_orders to service_role;
grant all on public.dcds_creator_order_items to service_role;
grant all on public.dcds_creator_ledger_events to service_role;
grant all on public.dcds_creator_payout_requests to service_role;

create or replace function private.dcds_reject_creator_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Creator commerce ledger events are append-only.' using errcode = '55000';
end;
$$;

drop trigger if exists dcds_creator_ledger_append_only on public.dcds_creator_ledger_events;
create trigger dcds_creator_ledger_append_only
before update or delete on public.dcds_creator_ledger_events
for each row execute function private.dcds_reject_creator_ledger_mutation();

comment on table public.dcds_creator_products is
  'Creator-submitted digital products. Only published, moderated fields are exposed through dcds_creator_public_products.';
comment on table public.dcds_creator_product_assets is
  'Private source-file metadata. Files remain visible only to the owner and DCDS administrators; buyers cannot download them in this release.';
comment on table public.dcds_creator_product_review_events is
  'Admin-only audit history for creator product moderation, including private internal review notes.';
comment on table public.dcds_creator_orders is
  'Separate creator-commerce payment records; checkout is disabled until reconciliation and release controls are approved.';
comment on table public.dcds_creator_order_items is
  'Immutable-style line snapshots separating gross price, DCDS platform fee, future affiliate commission and creator net value.';
comment on table public.dcds_creator_ledger_events is
  'Append-only, idempotent creator commerce accounting events. Not mixed with course or affiliate ledgers.';
comment on table public.dcds_creator_payout_requests is
  'Reserved creator payout workflow. Creator payouts are disabled and no client role can create or approve a request.';


    and (select private.dcds_creator_can_manage_product_file(((storage.foldername(name))[2])::uuid))
  );

drop policy if exists "Creators and admins read private creator product files" on storage.objects;
create policy "Creators and admins read private creator product files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'dcds-creator-product-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_dcds_admin())
    )
  );

drop policy if exists "Creators and admins remove private creator product files" on storage.objects;
create policy "Creators and admins remove private creator product files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'dcds-creator-product-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_dcds_admin())
    )
  );

create table if not exists public.dcds_creator_product_review_events (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.dcds_creator_products(id) on delete cascade,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('submitted','reviewing','changes_requested','published','rejected','archived')),
  creator_message text check (creator_message is null or char_length(creator_message) <= 1500),
  internal_note text check (internal_note is null or char_length(internal_note) <= 3000),
  created_at timestamptz not null default now()
);

alter table public.dcds_creator_product_review_events enable row level security;
revoke all on public.dcds_creator_product_review_events from public, anon, authenticated;
grant select on public.dcds_creator_product_review_events to authenticated;

drop policy if exists "Only DCDS admins view creator product review audit" on public.dcds_creator_product_review_events;
create policy "Only DCDS admins view creator product review audit"
  on public.dcds_creator_product_review_events for select to authenticated
  using ((select public.is_dcds_admin()));

create or replace function private.dcds_creator_touch_product()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists dcds_creator_products_touch_updated_at on public.dcds_creator_products;
create trigger dcds_creator_products_touch_updated_at
before update on public.dcds_creator_products
for each row execute function private.dcds_creator_touch_product();

create or replace function private.dcds_submit_creator_product(p_product_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.dcds_creator_products%rowtype;
  v_asset_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to submit a creator product.' using errcode = '28000';
  end if;

  select * into v_product
  from public.dcds_creator_products
  where id = p_product_id and creator_user_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'Creator product was not found.' using errcode = 'P0002';
  end if;

  if v_product.moderation_status not in ('draft','changes_requested') then
    raise exception 'Only a draft or returned product can be submitted.' using errcode = '55000';
  end if;

  if not exists (
    select 1 from public.dcds_creator_commerce_controls c
    join public.dcds_creator_eligibility e on e.user_id = (select auth.uid())
    where c.singleton_id = true and c.marketplace_enabled and c.creator_submissions_enabled
      and e.age_band = '18_plus' and e.eligibility_status = 'approved'
  ) then
    raise exception 'Creator submissions are available only to DCDS-approved adult creators in this release.' using errcode = '42501';
  end if;

  if v_product.ownership_attested is not true
     or char_length(btrim(v_product.ownership_statement)) < 30
     or char_length(btrim(v_product.license_terms)) < 20
     or char_length(btrim(v_product.refund_terms)) < 30 then
    raise exception 'Complete the ownership, licence and refund declarations before submitting.' using errcode = '23514';
  end if;

  select count(*) into v_asset_count
  from public.dcds_creator_product_assets a
  join storage.objects o
    on o.bucket_id = 'dcds-creator-product-files'
   and o.name = a.storage_path
  where a.product_id = p_product_id
    and a.creator_user_id = (select auth.uid());

  if v_asset_count <> 1 then
    raise exception 'Upload one original product file before submitting.' using errcode = '23514';
  end if;

  update public.dcds_creator_products
     set moderation_status = 'submitted',
         creator_feedback = null,
         updated_at = pg_catalog.now()
   where id = p_product_id;

  return pg_catalog.jsonb_build_object('success', true, 'product_id', p_product_id, 'status', 'submitted');
end;
$$;

revoke all on function private.dcds_submit_creator_product(uuid) from public, anon;
grant execute on function private.dcds_submit_creator_product(uuid) to authenticated;

create or replace function public.dcds_submit_creator_product(p_product_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.dcds_submit_creator_product(p_product_id);
$$;

revoke all on function public.dcds_submit_creator_product(uuid) from public, anon;
grant execute on function public.dcds_submit_creator_product(uuid) to authenticated;

create or replace function private.dcds_admin_review_creator_product(
  p_product_id uuid,
  p_action text,
  p_creator_message text default null,
  p_internal_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.dcds_creator_products%rowtype;
  v_target_status text;
  v_message text := nullif(pg_catalog.btrim(coalesce(p_creator_message,'')),'');
  v_internal text := nullif(pg_catalog.btrim(coalesce(p_internal_note,'')),'');
begin
  if (select auth.uid()) is null or not (select public.is_dcds_admin()) then
    raise exception 'Registered DCDS administrator access is required.' using errcode = '42501';
  end if;

  v_target_status := case p_action
    when 'request_changes' then 'changes_requested'
    when 'publish' then 'published'
    when 'reject' then 'rejected'
    when 'archive' then 'archived'
    when 'start_review' then 'reviewing'
    else null
  end;

  if v_target_status is null then
    raise exception 'Unsupported creator product review action.' using errcode = '22023';
  end if;

  select * into v_product
  from public.dcds_creator_products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'Creator product was not found.' using errcode = 'P0002';
  end if;

  if p_action in ('request_changes','reject') and (v_message is null or char_length(v_message) < 15) then
    raise exception 'Provide a clear creator-facing explanation before returning or rejecting a product.' using errcode = '22023';
  end if;

  if p_action = 'publish' then
    if v_product.moderation_status not in ('submitted','reviewing') then
      raise exception 'Only a submitted product can be published.' using errcode = '55000';
    end if;
    if not exists (
      select 1 from public.dcds_creator_eligibility e
      where e.user_id = v_product.creator_user_id
        and e.age_band = '18_plus' and e.eligibility_status = 'approved'
    ) then
      raise exception 'The creator must retain approved adult eligibility before publication.' using errcode = '42501';
    end if;
    if v_product.ownership_attested is not true
       or v_product.price_amount <= 0
       or v_product.currency not in ('NGN','USD','GBP','EUR')
       or char_length(btrim(v_product.license_terms)) < 20
       or char_length(btrim(v_product.refund_terms)) < 30
       or not exists (
          select 1
          from public.dcds_creator_product_assets a
          join storage.objects o
            on o.bucket_id = 'dcds-creator-product-files'
           and o.name = a.storage_path
          where a.product_id = p_product_id
       ) then
      raise exception 'The product is missing a required ownership, licence, refund or source-file check.' using errcode = '23514';
    end if;
  end if;

  update public.dcds_creator_products
     set moderation_status = v_target_status,
         creator_feedback = v_message,
         published_at = case when p_action = 'publish' then pg_catalog.now()
                             when p_action = 'archive' then null
                             else published_at end,
         updated_at = pg_catalog.now()
   where id = p_product_id;

  insert into public.dcds_creator_product_review_events(
    product_id, reviewer_user_id, action, creator_message, internal_note
  )
  values (
    p_product_id, (select auth.uid()), v_target_status, v_message, v_internal
  );

  return pg_catalog.jsonb_build_object('success', true, 'product_id', p_product_id, 'status', v_target_status);
end;
$$;

revoke all on function private.dcds_admin_review_creator_product(uuid,text,text,text) from public, anon;
grant execute on function private.dcds_admin_review_creator_product(uuid,text,text,text) to authenticated;

create or replace function public.dcds_admin_review_creator_product(
  p_product_id uuid,
  p_action text,
  p_creator_message text default null,
  p_internal_note text default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.dcds_admin_review_creator_product(p_product_id,p_action,p_creator_message,p_internal_note);
$$;

revoke all on function public.dcds_admin_review_creator_product(uuid,text,text,text) from public, anon;
grant execute on function public.dcds_admin_review_creator_product(uuid,text,text,text) to authenticated;

-- Narrow creator read function avoids granting students access to creator identity UUIDs.
create or replace function private.dcds_creator_my_products()
returns table (
  id uuid, creator_display_name text, title text, slug text, short_description text,
  description text, category text, product_type text, price_amount numeric, currency text,
  preview_url text, license_type text, license_terms text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to view your creator products.' using errcode = '28000';
  end if;
  return query
  select p.id,p.creator_display_name,p.title,p.slug,p.short_description,p.description,
         p.category,p.product_type,p.price_amount,p.currency,p.preview_url,p.license_type,
         p.license_terms,p.refund_terms,p.moderation_status,p.creator_feedback,p.published_at,
         p.created_at,p.updated_at
  from public.dcds_creator_products p
  where p.creator_user_id=(select auth.uid())
  order by p.updated_at desc;
end;
$$;
revoke all on function private.dcds_creator_my_products() from public, anon, authenticated;
grant execute on function private.dcds_creator_my_products() to authenticated;
create or replace function public.dcds_creator_my_products()
returns table (
  id uuid, creator_display_name text, title text, slug text, short_description text,
  description text, category text, product_type text, price_amount numeric, currency text,
  preview_url text, license_type text, license_terms text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $ select * from private.dcds_creator_my_products(); $;
revoke all on function public.dcds_creator_my_products() from public, anon;
grant execute on function public.dcds_creator_my_products() to authenticated;

-- Admin queue returns private review fields only after a server-side admin check.
create or replace function private.dcds_admin_list_creator_products()
returns table (
  id uuid, creator_user_id uuid, creator_display_name text, title text, slug text,
  short_description text, description text, category text, product_type text,
  price_amount numeric, currency text, preview_url text, license_type text, license_terms text,
  ownership_attested boolean, ownership_statement text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (select public.is_dcds_admin()) then
    raise exception 'Registered DCDS administrator access is required.' using errcode = '42501';
  end if;
  return query
  select p.id,p.creator_user_id,p.creator_display_name,p.title,p.slug,p.short_description,
         p.description,p.category,p.product_type,p.price_amount,p.currency,p.preview_url,
         p.license_type,p.license_terms,p.ownership_attested,p.ownership_statement,p.refund_terms,
         p.moderation_status,p.creator_feedback,p.published_at,p.created_at,p.updated_at
  from public.dcds_creator_products p
  order by p.created_at desc;
end;
$$;
revoke all on function private.dcds_admin_list_creator_products() from public, anon, authenticated;
grant execute on function private.dcds_admin_list_creator_products() to authenticated;
create or replace function public.dcds_admin_list_creator_products()
returns table (
  id uuid, creator_user_id uuid, creator_display_name text, title text, slug text,
  short_description text, description text, category text, product_type text,
  price_amount numeric, currency text, preview_url text, license_type text, license_terms text,
  ownership_attested boolean, ownership_statement text, refund_terms text,
  moderation_status text, creator_feedback text, published_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $ select * from private.dcds_admin_list_creator_products(); $;
revoke all on function public.dcds_admin_list_creator_products() from public, anon;
grant execute on function public.dcds_admin_list_creator_products() to authenticated;

create or replace view public.dcds_creator_public_products
with (security_invoker = true)
as
select
  id, slug, creator_display_name, title, short_description, description, category,
  product_type, price_amount, currency, preview_url, license_type, license_terms,
  refund_terms, published_at
from public.dcds_creator_products
where moderation_status = 'published';

grant select on public.dcds_creator_public_products to anon, authenticated;

-- Future commerce records are isolated from course orders and the existing 60/40 affiliate programme.
-- No browser role can create a paid order, write a ledger event, or request/release a creator payout.
create table if not exists public.dcds_creator_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_user_id uuid not null references auth.users(id) on delete restrict,
  tx_ref text not null unique,
  provider_transaction_id text unique,
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  gross_total numeric(14,2) not null check (gross_total > 0),
  platform_fee_total numeric(14,2) not null default 0 check (platform_fee_total >= 0),
  affiliate_commission_total numeric(14,2) not null default 0 check (affiliate_commission_total >= 0),
  creator_net_total numeric(14,2) not null default 0 check (creator_net_total >= 0),
  status text not null default 'pending'
    check (status in ('pending','paid','failed','refunded','reversed','cancelled')),
  payment_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    platform_fee_total + affiliate_commission_total + creator_net_total <= gross_total
  )
);

create table if not exists public.dcds_creator_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.dcds_creator_orders(id) on delete restrict,
  product_id uuid references public.dcds_creator_products(id) on delete set null,
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  title_snapshot text not null,
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  gross_amount numeric(14,2) not null check (gross_amount > 0),
  platform_fee_amount numeric(14,2) not null default 0 check (platform_fee_amount >= 0),
  affiliate_commission_amount numeric(14,2) not null default 0 check (affiliate_commission_amount >= 0),
  creator_net_amount numeric(14,2) not null default 0 check (creator_net_amount >= 0),
  created_at timestamptz not null default now(),
  check (platform_fee_amount + affiliate_commission_amount + creator_net_amount <= gross_amount)
);

create index if not exists dcds_creator_order_items_creator_idx
  on public.dcds_creator_order_items(creator_user_id, created_at desc);

create table if not exists public.dcds_creator_ledger_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.dcds_creator_orders(id) on delete restrict,
  order_item_id uuid references public.dcds_creator_order_items(id) on delete restrict,
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null check (event_type in (
    'sale_gross','platform_fee','affiliate_commission','creator_credit',
    'refund_debit','payout_debit','payout_reversal'
  )),
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  amount numeric(14,2) not null check (amount > 0),
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists dcds_creator_ledger_creator_time_idx
  on public.dcds_creator_ledger_events(creator_user_id, created_at desc);
create index if not exists dcds_creator_ledger_order_idx
  on public.dcds_creator_ledger_events(order_id, created_at);

create table if not exists public.dcds_creator_payout_requests (
  id uuid primary key default gen_random_uuid(),
  creator_user_id uuid not null references auth.users(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('NGN','USD','GBP','EUR')),
  status text not null default 'blocked'
    check (status in ('blocked','requested','under_review','approved','paid','rejected','reversed')),
  provider_reference text unique,
  requested_at timestamptz,
  processed_at timestamptz,
  admin_note text check (admin_note is null or char_length(admin_note) <= 1500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dcds_creator_payout_requests_creator_idx
  on public.dcds_creator_payout_requests(creator_user_id, created_at desc);

alter table public.dcds_creator_orders enable row level security;
alter table public.dcds_creator_order_items enable row level security;
alter table public.dcds_creator_ledger_events enable row level security;
alter table public.dcds_creator_payout_requests enable row level security;

revoke all on public.dcds_creator_orders from public, anon, authenticated;
revoke all on public.dcds_creator_order_items from public, anon, authenticated;
revoke all on public.dcds_creator_ledger_events from public, anon, authenticated;
revoke all on public.dcds_creator_payout_requests from public, anon, authenticated;
grant all on public.dcds_creator_orders to service_role;
grant all on public.dcds_creator_order_items to service_role;
grant all on public.dcds_creator_ledger_events to service_role;
grant all on public.dcds_creator_payout_requests to service_role;

create or replace function private.dcds_reject_creator_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Creator commerce ledger events are append-only.' using errcode = '55000';
end;
$$;

drop trigger if exists dcds_creator_ledger_append_only on public.dcds_creator_ledger_events;
create trigger dcds_creator_ledger_append_only
before update or delete on public.dcds_creator_ledger_events
for each row execute function private.dcds_reject_creator_ledger_mutation();

comment on table public.dcds_creator_products is
  'Creator-submitted digital products. Only published, moderated fields are exposed through dcds_creator_public_products.';
comment on table public.dcds_creator_product_assets is
  'Private source-file metadata. Files remain visible only to the owner and DCDS administrators; buyers cannot download them in this release.';
comment on table public.dcds_creator_product_review_events is
  'Admin-only audit history for creator product moderation, including private internal review notes.';
comment on table public.dcds_creator_orders is
  'Separate creator-commerce payment records; checkout is disabled until reconciliation and release controls are approved.';
comment on table public.dcds_creator_order_items is
  'Immutable-style line snapshots separating gross price, DCDS platform fee, future affiliate commission and creator net value.';
comment on table public.dcds_creator_ledger_events is
  'Append-only, idempotent creator commerce accounting events. Not mixed with course or affiliate ledgers.';
comment on table public.dcds_creator_payout_requests is
  'Reserved creator payout workflow. Creator payouts are disabled and no client role can create or approve a request.';

