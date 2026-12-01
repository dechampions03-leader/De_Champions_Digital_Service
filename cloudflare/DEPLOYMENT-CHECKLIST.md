# DCDS Cloudflare Deployment Checklist

This checklist is for the staged R2 transition in pull request #196.
Do not merge the website changes until each deployed Worker passes its live tests.

## Preserve the existing migration service

- Keep `dcds-media-migration` deployed and unchanged for the completed Showcase copy job.
- Keep its existing `MIGRATION_TOKEN` secret private.
- Keep the 26 copied Showcase objects in the private `dcds-public-media` bucket.
- Do not delete any Supabase Storage originals in this rollout.

## Supabase quota trace (last 24 hours: November 30 04:00 to December 1 04:00 UTC)

The Production organization is on the Free plan. The Supabase production project is `ACTIVE_HEALTHY`; the PostgreSQL database is approximately 21.3 MiB, well below the Free-plan 500 MiB database-size allowance. File objects in Supabase Storage total approximately 210.77 MiB, below the 1 GiB file-storage allowance.

The unified edge logs show the strongest likely cause of the quota warning is cached Storage egress from the public Creative Showcase bucket:

- 433 total GET requests for Showcase media were logged.
- 429 of the 433 were CDN cache hits; 4 were cache misses.
- Summing recorded response Content-Length values gives approximately 2,953.66 MiB (about 2.88 GiB) of cached responses in that 24-hour sample, plus approximately 3.22 MiB from cache misses.
- Most transferred bytes came from HTTP 206 video range responses, showing repeated video streaming/seeking reads, rather than database size growth.
- Supabase documents 5 GB/month cached egress and 5 GB/month uncached egress on Free. This is an approximate log-derived sample, not the invoice's official usage counter; compare against the Organization Usage page for exact billing-cycle totals.

Other operational signals in the same window:

- 1,084 PostgREST requests; 0 server errors and one 401 to the bare `/rest/v1/` endpoint from an unauthenticated Python client.
- 111 Edge Function invocations; 0 logged error events or HTTP failures.
- 0 logged Storage API responses with status 400 or higher.
- Supabase Health issue checks: no health findings.
- This points to a quota/egress problem, not a current database outage.

The decisive mitigation is to switch every Showcase media read to the deployed `dcds-public-media` Worker after its live media test passes. Copying an object to R2 without changing the live URL would not reduce Supabase egress.

## Storage inventory and cleanup hold (December 1, 2026)

Supabase Storage inventory from the Production database:

| Supabase bucket | Objects | Stored size |
|---|---:|---:|
| `dcds-creative-showcase` | 26 | 208.76 MiB |
| `dcds-community-avatars` | 1 | 2.01 MiB |
| `dcds-community-credentials` | 0 | 0 MiB |
| `dcds-community-posts` | 0 | 0 MiB |
| `dcds-payment-receipts` | 0 | 0 MiB |
| **Total** | **27** | **210.77 MiB** |

R2 inventory at the same audit:

| R2 bucket | Objects | Stored size |
|---|---:|---:|
| `dcds-public-media` | 26 | 208.76 MiB |
| `dcds-protected-learning` | 0 | 0 MiB |
| `dcds-signature-audio` | 1 | 27.43 MiB |
| **Total** | **27** | **236.19 MiB** |

The 26 Showcase source keys all exist in R2 with matching object sizes and matching key names. 21 source ETags match the R2 ETags; five source videos have Supabase multipart ETags (suffix `-2`), so these ETags are not directly comparable to the single-part R2 ETags. Run content-hash verification for those five objects before deleting the Supabase originals.

One private community avatar (2.01 MiB) remains in Supabase and has not yet been copied to `dcds-protected-learning`. The other three private Supabase buckets are empty.

**Cleanup hold:** Do not delete any Supabase Storage objects until the website PR is published, the public media and protected-file user flows pass, all copied files have been verified (including content hashes for the five multipart-source videos), and a recoverable backup is retained. Supabase database rows, student work metadata, course records, payment evidence records, enrolments, grades, certificates and user accounts must remain intact.

## 1. Public Showcase Worker

Source:

`cloudflare/workers/dcds-public-media/worker.js`

Deployment status (December 1, 2026):

- Full DCDS source uploaded and deployed to `dcds-public-media`; latest version `d84b46e8-cf27-4398-9269-1099a0ff85cd` receives 100% traffic.
- `MEDIA_BUCKET` is connected to `dcds-public-media`.
- Workers.dev is enabled.
- The Production `SUPABASE_PUBLISHABLE_KEY` binding is now present as a plain-text variable. This is the Supabase publishable key (not a service-role/secret key), so it is designed to be publishable; the Worker can read it as `env.SUPABASE_PUBLISHABLE_KEY`.
- Public upload uses `FixedLengthStream` and removes failed/mismatched writes.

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
- Latest deployment version: `dc85b0f8-d9d5-4fbf-afb8-de33037ac3fd` (100% traffic).
- Production R2 binding `PROTECTED_BUCKET` is configured for `dcds-protected-learning`.
- Production `secret_text` binding `SUPABASE_PUBLISHABLE_KEY` is present.
- Founder opened the live `/health` endpoint on December 1, 2026; screenshot confirmed `status: online`, `privateBucketConfigured: true` and `publishableKeyConfigured: true`.
- Workers.dev is enabled for this Worker at `https://dcds-protected-files.dechampions03.workers.dev`.
- This Worker does not need `MEDIA_BUCKET`; keep the public bucket binding on `dcds-public-media` only.
- Do not add a Supabase service-role key. Do not move `MIGRATION_TOKEN` into this Worker.

Upload and delivery safeguards:

- Actual streamed bytes are counted and checked against the declared size and per-file limit.
- `FixedLengthStream` gives R2 the known stream length it requires; a failed or mismatched upload is cleaned up.
- The byte-range expression is corrected so protected video seeking can parse normal `bytes=start-end` requests.
- Assignment and course-resource uploads are capped at 50 MiB.

Live checks still pending: authenticated uploads/reads, role separation, and byte-range playback.

1. Open `/health`; it should report `privateBucketConfigured: true` and `publishableKeyConfigured: true`.
2. Test community avatar, post image and credential uploads/reads with active Community access.
3. Confirm another student cannot read a private credential or an unapproved post image.
4. Test a payment receipt with a DCDS administrator.
5. Test a file attachment on an enrolled published assignment; verify an unenrolled user receives 403.
6. Test an admin course resource upload, then access it as an enrolled student and confirm a non-enrolled student is denied.
7. Test protected video playback and seeking (HTTP byte ranges).

The upload cap is 50 MiB for assignment files and new course resources in this first release. Larger files require resumable R2 multipart uploads.

## 3. Prompt Studio Worker

Source:

`cloudflare/workers/dcds-prompt-library/worker.js`

Deployment status (December 1, 2026):

- Full DCDS Prompt Studio source (75,571 bytes) uploaded and deployed as `dcds-prompt-library`; latest version `313a5142-5052-448b-8cf2-acd17f38426a` receives 100% traffic.
- Workers.dev is enabled at `https://dcds-prompt-library.dechampions03.workers.dev`.
- No R2 binding is needed for the dynamically generated prompt combinations.
- The Production `SUPABASE_PUBLISHABLE_KEY` secret binding is now present. Health and authenticated prompt requests can now read it as `env.SUPABASE_PUBLISHABLE_KEY`.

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
