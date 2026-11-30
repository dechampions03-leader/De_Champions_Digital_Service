# DCDS Cloudflare R2 Showcase delivery

This change routes the 26 migrated public Showcase media paths through the
`dcds-media-migration` Worker while leaving Supabase as a fallback for any
media path not in the migrated allowlist.

## Worker prerequisite

The R2 bucket must remain private. The Worker must have the Production R2
binding:

- Variable name: `MEDIA_BUCKET`
- Bucket: `dcds-public-media`

The Worker already contains the `FILES` manifest and the authenticated
`/migrate-batch` endpoint. Add the code in `public-media-route.js` inside
the Worker's `fetch(request, env)` method, after the `/migrate-batch` handler
and before its final Not found response.

Save and deploy the Worker. The route serves only exact keys in the existing
`FILES` allowlist, supports GET, HEAD and byte-range requests for video
playback, and does not enable public access on the R2 bucket.

## Verify before publishing the website change

Open this URL in a browser after deploying the Worker route:

`https://dcds-media-migration.dechampions03.workers.dev/media/graphic-design/4/42cd40a6-e958-44b6-9770-788f6ea9922b.jpg`

Expected result: the actual JPEG image is returned. A 404 means the object
is not present at that exact R2 key; do not merge the website change until
the object is verified.

## Website behavior

The Home Showcase loader sends the exact 26 migrated paths to the Worker.
Any path outside that allowlist continues using the existing Supabase public
URL, so current admin uploads and non-migrated content keep their existing
behavior during this transition.

Do not delete Supabase originals during this stage.
