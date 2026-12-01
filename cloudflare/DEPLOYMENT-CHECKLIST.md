# DCDS Cloudflare Deployment Checklist

This checklist is for the staged R2 transition in pull request #196.
Do not merge the website changes until each deployed Worker passes its live tests.

## Preserve the existing migration service

- Keep `dcds-media-migration` deployed and unchanged for the completed Showcase copy job.
- Keep its existing `MIGRATION_TOKEN` secret private.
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
4. Test admin upload, publish, replacement, removal, and public Home playback.

## 2. Protected Files Worker

Source:

`cloudflare/workers/dcds-protected-files/worker.js`

Deployment status (December 1, 2026):

- Uploaded and deployed to Worker `dcds-protected-files` through the Cloudflare API.
- Latest deployment version: `854a3fd5-b77a-4aa4-9c2c-8deac5a60643` (100% traffic).
- Production R2 binding `PROTECTED_BUCKET` is configured for `dcds-protected-learning`.
- Production `secret_text` binding `SUPABASE_PUBLISHABLE_KEY` is present. Cloudflare does not return the secret value through settings APIs; confirm runtime availability using the health endpoint.
- Workers.dev is enabled for this Worker at `https://dcds-protected-files.dechampions03.workers.dev`.
- This Worker does not need `MEDIA_BUCKET`; keep the public bucket binding on `dcds-public-media` only.
- Do not add a Supabase service-role key. Do not move `MIGRATION_TOKEN` into this Worker.

Upload safeguards:

- Actual streamed bytes are counted and checked against the declared size and per-file limit.
- `FixedLengthStream` gives R2 the known stream length it requires; a failed or mismatched upload is cleaned up.
- Assignment and course-resource uploads are capped at 50 MiB.

Live checks (still pending):

1. Open `/health`; it should report `privateBucketConfigured: true` and `publishableKeyConfigured: true`.
2. Test community avatar, post image and credential uploads/reads with active Community access.
3. Confirm another student cannot read a private credential or an unapproved post image.
4. Test a payment receipt with a DCDS administrator.
5. Test a file attachment on an enrolled published assignment; verify an unenrolled user receives 403.
6. Test an admin course resource upload, then access it as an enrolled student and confirm a non-enrolled student is denied.
7. Test protected video playback and seeking (HTTP byte ranges).

The upload cap is 50 MiB for assignment files and new course resources in this first release. Larger files require resumable R2 multipart uploads.

## 3. Prompt Studio Worker

Deploy source:

`cloudflare/workers/dcds-prompt-library/worker.js`

Cloudflare configuration:

- Worker name: `dcds-prompt-library`
- Production text variable: `SUPABASE_PUBLISHABLE_KEY` (same DCDS Production publishable key)
- No R2 binding is needed for the dynamically generated prompt combinations.

Live checks:

1. Open `/health`; it should report `status: online`, `publishableKeyConfigured: true`, `promptCount: 60000` and `pageSize: 16`.
2. Confirm the generator reports 60,000 combinations and 16 items per page.
3. Verify an enrolled verified student can browse/search/filter the library.
4. Verify a verified but non-enrolled user receives 403.
5. Verify a signed-out/unverified user receives 401.
6. Verify an authorized DCDS administrator receives `admin_preview`.
7. Confirm categories, platform filters, style filters, page totals and prompt cards match the current Supabase Edge Function behavior.

Keep the active Supabase Edge Function `dcds-prompt-library` enabled as rollback until these checks pass and the website has switched.

## 4. Final publication and cleanup

- Only after all Worker tests above pass should pull request #196 be merged and GitHub Pages publish.
- Keep all original Supabase files until a complete per-bucket inventory, verified copy, user-flow tests and a recoverable backup are confirmed.
- Do not delete database records, course enrolments, student accounts, payments, grades or certificate metadata.
