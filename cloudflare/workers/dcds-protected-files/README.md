# DCDS Protected Files Worker

Deploy this source as a separate Cloudflare Worker named `dcds-protected-files`. Do not attach this binding to `dcds-public-media` or `dcds-media-migration`.

## Production resources

- R2 bucket: create a separate private bucket named `dcds-protected-learning`.
- R2 binding variable: `PROTECTED_BUCKET` → `dcds-protected-learning`.
- Runtime text variable: `SUPABASE_PUBLISHABLE_KEY` → the existing DCDS Production publishable key for project `qxsenflgaweeadvggnyp`.

Keep the bucket's public access disabled. Do not add a Supabase service-role key to this Worker. It forwards the signed-in user's own Supabase access token to Supabase Auth and PostgREST so Supabase RLS still makes the row-visibility decision.

## Current upload routes

- Student community avatar: `<user-uuid>/r2-avatar/<uuid>.<jpg|png|webp>` (3 MiB).
- Student community project image: `<user-uuid>/r2-project/<uuid>.<jpg|png|webp>` (5 MiB).
- Student community credential: `<user-uuid>/r2-credential/<uuid>.<pdf|jpg|png>` (8 MiB).
- Administrator payment receipt: `<order-uuid>/r2-receipt/<uuid>.<pdf|jpg|png|webp>` (8 MiB).

The Worker validates authenticated and verified DCDS users, checks active DCDS Community access for avatar/project/credential uploads, checks DCDS administrator access for payment receipts, checks file signatures, and verifies the resulting R2 object size.

Private reads require the caller's bearer token. Profile, post, and credential reads are checked against the relevant Supabase row using the caller's own RLS permissions. Receipt reads require an authorized DCDS administrator. The Worker does not issue anonymous object URLs.

## Existing Supabase objects

Existing avatar, community-post, credential, and payment-receipt objects are not migrated by this initial code change. The frontend preserves Supabase signed-URL fallback for legacy paths. New uploads use R2 after the Worker is deployed and the GitHub branch is published.

Do not delete legacy Supabase objects until they are inventoried, copied, verified, tested through the new protected Worker, and backed up.

## Not yet covered

The current codebase does not expose a direct file-upload form for assignment submissions or course materials: the existing assignment flow uses submission URLs, and the course learning-resource page accepts share links. Build and test a dedicated private assignment/course-resource upload flow before claiming those categories have switched to R2.
