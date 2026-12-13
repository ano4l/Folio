-- Run after 202612130003_workspace_sync.sql, which creates public.workspace_items.
-- Adds the record kinds for the learning loop and the application tracker:
-- attempts, applications, past papers, saved lessons and study sessions.
-- Safe to run more than once: the old check is dropped if present and the
-- full list is added again.
do $$
declare
  existing record;
begin
  if to_regclass('public.workspace_items') is null then
    raise exception 'public.workspace_items does not exist: run 202612130003_workspace_sync.sql first';
  end if;
  -- The original check was declared inline, so drop whichever check
  -- constraints on this table mention the kind column, whatever their names.
  for existing in
    select con.conname
    from pg_constraint con
    join pg_attribute att
      on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
    where con.conrelid = 'public.workspace_items'::regclass
      and con.contype = 'c'
      and att.attname = 'kind'
  loop
    execute format('alter table public.workspace_items drop constraint %I', existing.conname);
  end loop;
  alter table public.workspace_items
    add constraint workspace_items_kind_check check (kind in (
      'space', 'note', 'card', 'quiz', 'chat', 'task', 'highlight', 'prefs',
      'attempt', 'application', 'paper', 'lesson', 'session'
    ));
end
$$;
