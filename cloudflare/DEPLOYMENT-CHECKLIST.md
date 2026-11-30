# DCDS Cloudflare Deployment Checklist

This checklist is for the staged R2 transition in pull request #196.
Do not merge the website changes until each deployed Worker passes its live tests.

## Preserve the existing migration service

- Keep `dcds-media-migration` deployed and unchanged.
- Keep the existing `MIGRATION_TOKEN` secret private.
- Keep the 26 copied Showcase objects in the private `dcds-public-media` bucket.
- Do not delete any Supabase Storage originals in this rollout.

## 1. Public Showcase Worker

Deploy source:

`cloudflare/workers/dcds-public-media/worker.js`

Cloudflare configuration:

- Worker name: `dcds-public-media`
- Production R2 binding name: `MEDIA_BUCKET`
- Selected R2 bucket: `dcds-public-media`
- Production text variable: `SUPABASE_PUBLISHABLE_KEY` (the existing DCDS Production publishable key for project `qxsenflgaweeadvggnyp`)

Live checks:

1. Open `/health`. It should report `status: online`, `bucketBindingConfigured: true`, and `publishableKeyConfigured: true`.
2. Open the published migrated image:
   `/media/ai-image-creativity/1/aab95e3c-cb16-4739-8724-894422a63251.png`
3. Confirm an unpublished/draft item is not available on the public media route.
4. After the website branch is published, test admin upload, publish, replacement, removal, and public Home playback.

The public media route checks the Supabase `dcds_showcase_items` row and only serves published records. Admin previews of unpublished R2 drafts use an authenticated route.

## 2. Protected student and administrator file Worker

Create a new R2 bucket named `dcds-protected-learning` and leave public access disabled.

Create a separate Worker named `dcds-protected-files` and deploy this source:

`cloudflare/workers/dcds-protected-files/worker.js`

Cloudflare configuration:

- Worker name: `dcds-protected-files`
- Production R2 binding name: `PROTECTED_BUCKET`
- Selected R2 bucket: `dcds-protected-learning`
- Production text variable: `SUPABASE_PUBLISHABLE_KEY` (same DCDS Production publishable key)

Live checks:

1. Open `/health`; it should report `privateBucketConfigured: true` and `publishableKeyConfigured: true`.
2. With a DCDS user account that has active Community access, test uploading and viewing that user's avatar, post image, and private credential.
3. Confirm another student cannot access the first student's private credential or unapproved post image.
4. Confirm cohort-approved avatar visibility follows the existing Supabase directory RLS/RPC result.
5. With an authorized administrator, test payment receipt upload, private receipt view, and receipt cleanup.
6. Confirm signed-out and unauthorized users receive 401/403 and cannot read private files.

Existing Supabase private files are still the fallback. This rollout does not delete or bulk-migrate old avatar, post, credential, or receipt objects.

## 3. Prompt Studio Worker

Deploy source:

`cloudflare/workers/dcds-prompt-library/worker.js`

Cloudflare configuration:

- Worker name: `dcds-prompt-library`
- Production text variable: `SUPABASE_PUBLISHABLE_KEY` (same DCDS Production publishable key)
- No R2 binding is needed for the dynamically generated prompt combinations.

Live checks:

1. Confirm `/health` if exposed by a later health route, or submit the frontend's protected prompt request.
2. Confirm the generator reports 60,000 combinations and 16 items per page.
3. Verify an enrolled verified student can browse/search/filter the library.
4. Verify a verified but non-enrolled user receives 403.
5. Verify a signed-out/unverified user receives 401.
6. Verify an authorized DCDS administrator receives `admin_preview`.
7. Confirm categories, platform filters, style filters, page totals and prompt cards match the current Supabase Edge Function behavior.

Keep the active Supabase Edge Function `dcds-prompt-library` enabled as rollback until these checks pass and the website has switched.

## Important scope limits

- The current assignment flow uses submission URLs; no direct assignment-file upload form was found in the inspected app code.
- The current course-resource manager accepts share links and does not upload files.
- Build and test dedicated private assignment/course-resource upload flows before claiming those categories are using R2.
- The first Showcase release keeps the existing 50 MiB upload limit. Larger videos need a resumable/multipart R2 workflow.

## Final publication and cleanup

- Only after all Worker tests above pass should pull request #196 be merged and GitHub Pages publish.
- Keep all original Supabase files until a complete per-bucket inventory, verified copy, user-flow tests and a recoverable backup are confirmed.
- Do not delete database records, course enrolments, student accounts, payments, grades or certificate metadata.
