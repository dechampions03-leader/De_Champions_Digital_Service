# DCDS Cloudflare R2 media migration

This branch prepares a staged move of DCDS public Showcase media to Cloudflare R2.
The 26 existing approved Showcase media objects have already been copied to the
private `dcds-public-media` R2 bucket by the separate migration Worker.

## Dedicated media Worker

Deploy `cloudflare/workers/dcds-public-media/worker.js` as Worker
`dcds-public-media`.

Production bindings and variables:

- R2 binding variable: `MEDIA_BUCKET`
- R2 bucket: `dcds-public-media`
- Text variable: `SUPABASE_PUBLISHABLE_KEY`
- Value: the same DCDS Production publishable key already used by
  `student-management.html` for project `qxsenflgaweeadvggnyp`.

The publishable key is a client-safe public key, not a service-role secret.
Never place a Supabase service-role key in this Worker. Upload/delete endpoints
verify the caller's Supabase access token and call the existing
`is_dcds_admin` database RPC before modifying R2.

The Worker serves objects from `/media/<object-key>` and supports GET, HEAD,
CORS, and single byte-range video requests. Its administrator routes are:

- `POST /admin/upload`: receives a raw file body with `Authorization`,
  `X-Object-Key`, `X-File-Size`, and its MIME `Content-Type` headers.
- `DELETE /admin/object`: deletes an R2 object after the same administrator
  verification.

The first Showcase upload release retains the existing 50 MiB per-file cap.
Larger video uploads require a separate multipart/resumable upload workflow;
do not send multi-gigabyte request bodies through this Worker endpoint.

## Showcase website behavior

- The 26 already migrated keys continue to use the new public-media Worker.
- New administrator Showcase uploads are written to R2 under keys beginning
  with `r2/<category>/<slot>/<uuid>.<extension>`.
- The Showcase row, title, description, MIME type, size, author, and publish
  status remain in Supabase PostgreSQL.
- Existing non-R2 paths continue using their current Supabase public URL.
- Legacy Supabase media files are deliberately retained during this stage.
  They must not be deleted until the replacement media has been tested and a
  recoverable backup has been confirmed.

The public R2 bucket binding serves only approved Showcase media. Do not use
this public delivery Worker for private student assignments, assessment files,
or premium course resources. Those require a separate private bucket and
authenticated student/enrolment checks.

## Verification before publication

1. Deploy the Worker with the binding and publishable-key variable above.
2. Open `/health`; the response should show both
   `bucketBindingConfigured: true` and `publishableKeyConfigured: true`.
3. Test the migrated image:
   `/media/ai-image-creativity/1/aab95e3c-cb16-4739-8724-894422a63251.png`.
4. Test an administrator Showcase upload using an authorized DCDS admin
   account and confirm the R2 object and corresponding Supabase metadata row.
5. Only then merge the website changes and publish the GitHub Pages update.

## Prompt Studio

The 60,000 Prompt Studio combinations are generated dynamically by the
`dcds-prompt-library` Supabase Edge Function; they are not 60,000 Storage
objects. Port that function separately to a dedicated Cloudflare Worker while
preserving verified-account, course-enrolment, and administrator checks.
Keep the Supabase Edge Function active until the replacement is proven and
the website has switched to it.
