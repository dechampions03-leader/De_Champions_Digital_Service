-- DCDS Community Web Push subscriptions.
-- Endpoints and encryption keys are private delivery credentials. Only the server-side
-- dcds-community-push Edge Function may read or write this table.
create table if not exists public.dcds_community_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) between 1 and 2048),
  p256dh text not null check (char_length(p256dh) between 16 and 256),
  auth text not null check (char_length(auth) between 8 and 256),
  expiration_time bigint,
  user_agent text not null default '' check (char_length(user_agent) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dcds_community_push_subscriptions_user_idx
  on public.dcds_community_push_subscriptions(user_id, updated_at desc);

alter table public.dcds_community_push_subscriptions enable row level security;

-- The browser never queries this table directly. The Edge Function uses the service role
-- after validating the caller's Supabase Auth token and room membership.
revoke all on table public.dcds_community_push_subscriptions from anon, authenticated;
grant all on table public.dcds_community_push_subscriptions to service_role;

comment on table public.dcds_community_push_subscriptions is
  'Private Web Push delivery endpoints. Never expose endpoint or encryption keys to clients.';
