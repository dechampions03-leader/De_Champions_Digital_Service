# DCDS Cloudflare R2 Showcase delivery

This branch prepares the DCDS Home Showcase to use the dedicated
`dcds-public-media` Worker for the 26 migrated public Showcase files.

## Cloudflare Worker setup

Create/deploy the Worker named `dcds-public-media` and attach the Production
R2 binding:

- Binding variable: `PUBLIC_MEDIA`
- R2 bucket: `dcds-public-media`

The matching Worker source is stored at
`cloudflare/workers/dcds-public-media/worker.js`.
It serves public-approved files from `/media/<object-key>`, supports GET,
HEAD and single byte-range requests for video playback, and is read-only.
The bucket itself remains private; public delivery is through the Worker.

## Verify before publishing

After deploying the Worker and confirming the binding, open:

`https://dcds-public-media.dechampions03.workers.dev/health`

The JSON response must show `status: online` and
`bucketBindingConfigured: true`.

Then test the first migrated image:

`https://dcds-public-media.dechampions03.workers.dev/media/graphic-design/4/42cd40a6-e958-44b6-9770-788f6ea9922b.jpg`

The browser must display the actual JPEG. If it returns 404, inspect the exact
R2 object key before merging the website change. If it returns 503, the R2
binding name is not attached as `PUBLIC_MEDIA`.

## Website behavior

The Home Showcase loader uses the R2 Worker URL for the 26 migrated keys.
Paths not in the migrated allowlist continue using Supabase public URLs so
unmigrated/current uploads remain available during the transition.

Do not delete Supabase originals during this stage.
