-- Event log the dashboard replays (signals, 3:00 PM closes, paper resets). Replaces the Vercel Blob files.
-- name = the same deterministic key the Blob store used, so a repeated TradingView alert is rejected by the primary key.
create table if not exists events (
  name text primary key,
  kind text not null check (kind in ('signal','window_end','reset')),
  at bigint not null,
  body jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists events_order on events (name);
alter table events enable row level security;
