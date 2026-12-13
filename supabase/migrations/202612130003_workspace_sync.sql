-- Cloud sync for study spaces, notes, cards, quizzes, chats, tasks and highlights.
-- Each record is one row; `rev` increases on every write so clients can ask
-- for everything that changed after the last revision they saw.
create sequence if not exists public.workspace_rev_seq;

create table if not exists public.workspace_items (
  user_id uuid not null references public.app_users(id) on delete cascade,
  kind text not null check (kind in ('space', 'note', 'card', 'quiz', 'chat', 'task', 'highlight', 'prefs')),
  id text not null check (char_length(id) between 1 and 200),
  data jsonb,
  deleted boolean not null default false,
  rev bigint not null default nextval('public.workspace_rev_seq'),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create index if not exists workspace_items_user_rev_idx on public.workspace_items(user_id, rev);

create or replace function public.workspace_items_touch() returns trigger
language plpgsql as $$
begin
  new.rev := nextval('public.workspace_rev_seq');
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists workspace_items_touch on public.workspace_items;
create trigger workspace_items_touch
  before insert or update on public.workspace_items
  for each row execute function public.workspace_items_touch();

-- Like the other Folio tables, browser clients get no direct policies:
-- Vercel routes validate the Folio session before using the service role.
alter table public.workspace_items enable row level security;
