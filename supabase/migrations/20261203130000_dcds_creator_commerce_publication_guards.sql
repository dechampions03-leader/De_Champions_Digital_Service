-- Phase 5 publication safeguards.
-- Public listings honor the marketplace switch. Publication is restricted to approved adult creators.
-- If an adult creator approval is revoked, published listings are automatically archived.

revoke select (creator_feedback)
  on public.dcds_creator_products
  from authenticated;

drop policy if exists "Public view published creator products" on public.dcds_creator_products;
create policy "Public view published creator products"
  on public.dcds_creator_products
  for select to anon, authenticated
  using (
    moderation_status = 'published'
    and exists (
      select 1
      from public.dcds_creator_commerce_controls c
      where c.singleton_id = true
        and c.marketplace_enabled = true
    )
  );

create or replace view public.dcds_creator_public_products
with (security_invoker = true)
as
select
  p.id, p.slug, p.creator_display_name, p.title, p.short_description, p.description, p.category,
  p.product_type, p.price_amount, p.currency, p.preview_url, p.license_type, p.license_terms,
  p.refund_terms, p.published_at
from public.dcds_creator_products p
where p.moderation_status = 'published'
  and exists (
    select 1
    from public.dcds_creator_commerce_controls c
    where c.singleton_id = true
      and c.marketplace_enabled = true
  );

grant select on public.dcds_creator_public_products to anon, authenticated;

create or replace function private.dcds_creator_guard_publication()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.moderation_status = 'published'
     and old.moderation_status is distinct from 'published' then
    if not exists (
      select 1
      from public.dcds_creator_commerce_controls c
      where c.singleton_id = true
        and c.marketplace_enabled = true
        and c.creator_submissions_enabled = true
    ) then
      raise exception 'Creator marketplace publication is currently disabled.' using errcode = '55000';
    end if;

    if not exists (
      select 1
      from public.dcds_creator_eligibility e
      where e.user_id = new.creator_user_id
        and e.age_band = '18_plus'
        and e.eligibility_status = 'approved'
    ) then
      raise exception 'Only an approved adult creator can publish a product listing.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.dcds_creator_guard_publication() from public, anon, authenticated;

drop trigger if exists dcds_creator_guard_publication on public.dcds_creator_products;
create trigger dcds_creator_guard_publication
before update of moderation_status on public.dcds_creator_products
for each row execute function private.dcds_creator_guard_publication();

create or replace function private.dcds_creator_archive_products_on_ineligibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message text := 'This listing has been archived because the creator no longer has active adult-selling eligibility. Contact DCDS Support for review.';
begin
  if old.eligibility_status = 'approved'
     and new.eligibility_status is distinct from 'approved' then
    insert into public.dcds_creator_product_review_events(
      product_id, reviewer_user_id, action, creator_message, internal_note
    )
    select p.id, new.reviewed_by, 'archived', v_message,
           'Automatically archived after creator eligibility changed from approved to ' || new.eligibility_status || '.'
    from public.dcds_creator_products p
    where p.creator_user_id = new.user_id
      and p.moderation_status = 'published'
      and new.reviewed_by is not null;

    update public.dcds_creator_products p
       set moderation_status = 'archived',
           published_at = null,
           creator_feedback = v_message,
           updated_at = pg_catalog.now()
     where p.creator_user_id = new.user_id
       and p.moderation_status = 'published';
  end if;
  return new;
end;
$$;

revoke all on function private.dcds_creator_archive_products_on_ineligibility() from public, anon, authenticated;

drop trigger if exists dcds_creator_archive_products_on_ineligibility on public.dcds_creator_eligibility;
create trigger dcds_creator_archive_products_on_ineligibility
after update of eligibility_status on public.dcds_creator_eligibility
for each row execute function private.dcds_creator_archive_products_on_ineligibility();
