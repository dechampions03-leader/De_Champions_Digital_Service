# DCDS Prompt Studio Cloudflare Worker

This Worker is a port of the active Supabase Edge Function
`dcds-prompt-library`. It preserves the original prompt-generation data,
60,000-combination calculation, pagination, filters, workflow instructions,
and prompt construction.

## Cloudflare setup

Create a separate Worker named `dcds-prompt-library` from
`worker.js`.

Add this Production runtime text variable:

- `SUPABASE_PUBLISHABLE_KEY`: the Production Supabase publishable key
  already used by `prompt-library.html` for project
  `qxsenflgaweeadvggnyp`.

Do not add a service-role key. The Worker forwards each student's own
Supabase access token to Supabase Auth and PostgREST, verifies the account,
checks the `ai-tools-prompts` course enrolment, and calls the existing
`is_dcds_admin` RPC. Supabase remains the identity and enrolment source.

The active Supabase Edge Function must remain enabled until:
1. the Cloudflare Worker is deployed with the publishable-key variable;
2. a verified enrolled student can retrieve prompt page 1 and filtered pages;
3. a non-enrolled verified student receives 403;
4. an unverified or signed-out user receives 401;
5. an authorized DCDS administrator receives `admin_preview`;
6. pagination, search, provider/category/style filters and the 60,000-card
   total behave as expected.

The frontend URL is configured in `prompt-library.html` to call
`https://dcds-prompt-library.dechampions03.workers.dev` on this branch.
Do not publish this frontend change until the Worker has passed the checks.

The prompt combinations are generated dynamically; there are no 60,000
individual storage files to copy or delete. Keep the current Supabase function
available as rollback until the Cloudflare version is proven in production.
