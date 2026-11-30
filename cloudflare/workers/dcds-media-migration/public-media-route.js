# Public media route moved to its own Worker

The DCDS public media delivery logic is no longer inserted into the migration Worker.

Use the dedicated Worker source at:

`cloudflare/workers/dcds-public-media/worker.js`

Deploy it as `dcds-public-media` with the Production R2 binding:

- Variable name: `MEDIA_BUCKET`
- Bucket: `dcds-public-media`

Keep `dcds-media-migration` dedicated to authenticated migration jobs.