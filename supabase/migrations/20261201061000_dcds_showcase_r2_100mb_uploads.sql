-- Keep Showcase metadata and moderation in Supabase while media bytes live in Cloudflare R2.
-- The public-facing file_size_bytes records may now describe R2 uploads up to 100 MB.

alter table public.dcds_showcase_items
  drop constraint if exists dcds_showcase_items_file_size_bytes_check;

alter table public.dcds_showcase_items
  add constraint dcds_showcase_items_file_size_bytes_check
  check (file_size_bytes > 0 and file_size_bytes <= 100000000);

alter table public.dcds_showcase_items
  drop constraint if exists dcds_showcase_items_check;

alter table public.dcds_showcase_items
  add constraint dcds_showcase_items_check
  check (
    (
      split_part(media_path, '/', 1) = category_slug
      and split_part(media_path, '/', 2) = slot_number::text
    )
    or
    (
      split_part(media_path, '/', 1) = 'r2'
      and split_part(media_path, '/', 2) = category_slug
      and split_part(media_path, '/', 3) = slot_number::text
    )
  );
