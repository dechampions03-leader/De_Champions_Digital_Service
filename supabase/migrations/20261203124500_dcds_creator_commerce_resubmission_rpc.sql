-- Phase 5 follow-up: owner-only product data for draft/returned resubmissions.
-- This RPC returns ownership fields only for the authenticated creator's own products.

create or replace function private.dcds_creator_my_products_full()
returns table (
  id uuid,
  creator_display_name text,
  title text,
  slug text,
  short_description text,
  description text,
  category text,
  product_type text,
  price_amount numeric,
  currency text,
  preview_url text,
  license_type text,
  license_terms text,
  ownership_attested boolean,
  ownership_statement text,
  refund_terms text,
  moderation_status text,
  creator_feedback text,
  published_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id, p.creator_display_name, p.title, p.slug, p.short_description, p.description,
    p.category, p.product_type, p.price_amount, p.currency, p.preview_url,
    p.license_type, p.license_terms, p.ownership_attested, p.ownership_statement,
    p.refund_terms, p.moderation_status, p.creator_feedback, p.published_at,
    p.created_at, p.updated_at
  from public.dcds_creator_products p
  where p.creator_user_id = (select auth.uid())
  order by p.updated_at desc;
$$;

revoke all on function private.dcds_creator_my_products_full() from public, anon, authenticated;
grant execute on function private.dcds_creator_my_products_full() to authenticated;

create or replace function public.dcds_creator_my_products_full()
returns table (
  id uuid,
  creator_display_name text,
  title text,
  slug text,
  short_description text,
  description text,
  category text,
  product_type text,
  price_amount numeric,
  currency text,
  preview_url text,
  license_type text,
  license_terms text,
  ownership_attested boolean,
  ownership_statement text,
  refund_terms text,
  moderation_status text,
  creator_feedback text,
  published_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $$
  select * from private.dcds_creator_my_products_full();
$$;

revoke all on function public.dcds_creator_my_products_full() from public, anon;
grant execute on function public.dcds_creator_my_products_full() to authenticated;
