-- Minimal Supabase-compatible auth shim so policies using auth.uid() work on
-- plain Postgres. Mirrors how Supabase resolves the current user from the
-- request.jwt.claims GUC.
create schema if not exists auth;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid
$$;

-- Vanilla Postgres (CI service container) lacks Supabase's default roles.
-- Create them idempotently so fixtures load on both plain PG and `supabase start`.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end
$$;

alter role service_role bypassrls;

drop table if exists documents;
create table documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  title text not null,
  is_public boolean not null default false
);
alter table documents enable row level security;

create policy doc_select_own_or_public on documents
  for select to authenticated
  using (owner_id = auth.uid() or is_public);

create policy doc_insert_own on documents
  for insert to authenticated
  with check (owner_id = auth.uid());

create policy doc_update_own on documents
  for update to authenticated
  using (owner_id = auth.uid());

create policy doc_delete_own on documents
  for delete to authenticated
  using (owner_id = auth.uid());

grant select, insert, update, delete on documents to anon, authenticated, service_role;

insert into documents (id, owner_id, title, is_public) values
  ('00000000-0000-4000-8000-000000000001', '11111111-1111-1111-1111-111111111111', 'u1-private', false),
  ('00000000-0000-4000-8000-000000000002', '11111111-1111-1111-1111-111111111111', 'u1-public',  true),
  ('00000000-0000-4000-8000-000000000003', '22222222-2222-2222-2222-222222222222', 'u2-public',  true),
  ('00000000-0000-4000-8000-000000000004', '22222222-2222-2222-2222-222222222222', 'u2-private', false);
-- Supabase grants these by default; direct calls like `select auth.uid()` need them.
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
