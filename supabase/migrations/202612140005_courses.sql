-- Shared courses with an AI policy and class statistics, registered LMS
-- platforms for LTI 1.3 launches, and WhatsApp linking and captures.
-- Everything here is additive. Until it is applied the routes that need it
-- answer "not set up" and every existing route keeps working.

-- A course its owner has published for others to join with a code.
create table if not exists public.shared_courses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.app_users(id) on delete cascade,
  code text not null default '' check (char_length(code) <= 40),
  institution text not null default '' check (char_length(institution) <= 120),
  name text not null check (char_length(name) between 1 and 120),
  -- [{ "id": text, "name": text, "prereqs": [id, ...] }], at most 60, checked by the route.
  concepts jsonb not null default '[]'::jsonb check (jsonb_typeof(concepts) = 'array'),
  policy text not null default 'open' check (policy in ('open', 'guided', 'feedback', 'off')),
  -- Eight characters with no I, L, O, 0 or 1.
  join_code text not null unique check (join_code ~ '^[A-HJKMNP-Z2-9]{8}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shared_courses_owner_idx on public.shared_courses(owner_id);

create table if not exists public.course_members (
  course_id uuid not null references public.shared_courses(id) on delete cascade,
  user_id uuid not null references public.app_users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'tutor', 'member')),
  joined_at timestamptz not null default now(),
  primary key (course_id, user_id)
);
create index if not exists course_members_user_idx on public.course_members(user_id);

-- One piece of evidence a member reported for a concept. The key makes a
-- retried upload harmless: the same attempt is stored once. The route keeps
-- at most 2000 rows for one member of one course.
create table if not exists public.course_attempts (
  course_id uuid not null references public.shared_courses(id) on delete cascade,
  user_id uuid not null references public.app_users(id) on delete cascade,
  concept_id text not null check (char_length(concept_id) between 1 and 120),
  kind text not null check (kind in ('choice', 'written', 'card', 'paper', 'diagnostic')),
  score real not null check (score >= 0 and score <= 1),
  at timestamptz not null,
  primary key (course_id, user_id, concept_id, kind, at)
);
create index if not exists course_attempts_concept_idx on public.course_attempts(course_id, concept_id);

-- Each learner's mean score per concept for one course, as a single JSON
-- value so the result is not cut off by the API's row limit. The route turns
-- this into coarse class statistics (nothing for a concept fewer than ten
-- learners have tried; otherwise a rounded mean and a stepped learner count)
-- and never returns the learner ids.
create or replace function public.course_learner_means(p_course_id uuid) returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('u', means.user_id, 'c', means.concept_id, 'm', means.mean)), '[]'::jsonb)
  from (
    select user_id, concept_id, avg(score)::real as mean
    from public.course_attempts
    where course_id = p_course_id
    group by user_id, concept_id
  ) as means;
$$;
revoke all on function public.course_learner_means(uuid) from public, anon, authenticated;
grant execute on function public.course_learner_means(uuid) to service_role;

-- LMS platforms allowed to launch Folio over LTI 1.3. Rows are added by an
-- administrator in the SQL editor; no route writes to this table. A launch
-- only redirects to the linked course's join page: it signs nobody in.
create table if not exists public.lti_platforms (
  id uuid primary key default gen_random_uuid(),
  issuer text not null check (char_length(issuer) between 1 and 500),
  client_id text not null check (char_length(client_id) between 1 and 200),
  auth_url text not null check (auth_url like 'https://%'),
  jwks_url text not null check (jwks_url like 'https://%'),
  deployment_id text not null check (char_length(deployment_id) between 1 and 200),
  course_id uuid references public.shared_courses(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (issuer, client_id)
);

-- A WhatsApp number linked to an account. Only a keyed hash of the number is
-- stored. `code` is the short-lived value the user sends as "LINK <code>".
create table if not exists public.whatsapp_links (
  user_id uuid primary key references public.app_users(id) on delete cascade,
  phone_hash text unique,
  code text unique,
  code_expires_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- Links a number to the account that created a code, in one transaction:
-- the number is released from any other account and attached to the new one
-- together, or not at all, so a failure never leaves a number unlinked.
-- Returns the account's id, or null when the code is unknown or has expired.
create or replace function public.whatsapp_link_number(p_code text, p_phone_hash text) returns uuid
language plpgsql
set search_path = public
as $$
declare
  target uuid;
begin
  select user_id into target from public.whatsapp_links
    where code = p_code and code_expires_at > now()
    for update;
  if not found then return null; end if;
  update public.whatsapp_links set phone_hash = null, verified_at = null
    where phone_hash = p_phone_hash and user_id <> target;
  update public.whatsapp_links
    set phone_hash = p_phone_hash, verified_at = now(), code = null, code_expires_at = null
    where user_id = target;
  return target;
end;
$$;
revoke all on function public.whatsapp_link_number(text, text) from public, anon, authenticated;
grant execute on function public.whatsapp_link_number(text, text) to service_role;

-- Text sent from a linked number, kept until the user files it in the web app.
create table if not exists public.whatsapp_captures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 2000),
  received_at timestamptz not null default now(),
  filed boolean not null default false,
  -- A keyed hash of WhatsApp's message id, so a redelivered message is saved
  -- once. The id itself contains the sender's number and is never stored.
  message_hash text unique check (message_hash is null or message_hash ~ '^[0-9a-f]{64}$')
);
create index if not exists whatsapp_captures_user_idx on public.whatsapp_captures(user_id, filed, received_at desc);

-- Like the other Folio tables, browser clients get no direct policies:
-- Vercel routes validate the Folio session before using the service role.
alter table public.shared_courses enable row level security;
alter table public.course_members enable row level security;
alter table public.course_attempts enable row level security;
alter table public.lti_platforms enable row level security;
alter table public.whatsapp_links enable row level security;
alter table public.whatsapp_captures enable row level security;
