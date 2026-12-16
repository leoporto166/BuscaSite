-- BuscaSite: esquema do banco (Supabase / Postgres), versão com login por usuário.
-- Cole este arquivo inteiro em: Supabase > SQL Editor > New query > Run.
-- Seguro para rodar mais de uma vez. Também migra a versão anterior (sem user_id).

-- Remove peças da versão antiga (servidor local + Google), se existirem.
drop function if exists public.reserve_google_usage(text, integer);
drop table if exists public.api_usage;
drop table if exists public.search_cache;

create table if not exists public.leads (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  category    text,
  address     text,
  city        text,
  phone       text,
  website     text,
  instagram   text,
  source      text not null check (source in ('osm', 'manual', 'overture')),
  source_id   text not null,
  has_site    boolean not null default false,
  score       integer not null default 0 check (score between 0 and 100),
  status      text not null default 'novo' check (status in ('novo', 'contatado', 'respondeu', 'fechado', 'descartado')),
  channel     text check (channel in ('whatsapp', 'instagram', 'email')),
  ai_summary  text,
  ai_offer    text,
  ai_message  text,
  notes       text,
  created_at  timestamptz not null default now()
);

-- Migração da versão antiga (tabela já existia sem user_id e permitia source 'google').
alter table public.leads add column if not exists user_id uuid not null default auth.uid() references auth.users (id) on delete cascade;
alter table public.leads drop constraint if exists leads_source_check;
alter table public.leads add constraint leads_source_check check (source in ('osm', 'manual', 'overture'));
alter table public.leads drop constraint if exists leads_source_source_id_key;
alter table public.leads drop constraint if exists leads_user_source_key;
alter table public.leads add constraint leads_user_source_key unique (user_id, source, source_id);

-- Por onde o lead foi abordado.
alter table public.leads add column if not exists channel text check (channel in ('whatsapp', 'instagram', 'email'));

create index if not exists idx_leads_user_status on public.leads (user_id, status);
create index if not exists idx_leads_user_score on public.leads (user_id, score desc);

-- Cache das buscas (evita repetir a mesma consulta ao OpenStreetMap).
create table public.search_cache (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key        text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- Segurança: RLS ligado; cada usuário só enxerga e altera as PRÓPRIAS linhas.
-- O papel anon (visitante sem login) não tem nenhum acesso.
alter table public.leads enable row level security;
alter table public.search_cache enable row level security;

drop policy if exists "leads do dono" on public.leads;
create policy "leads do dono" on public.leads
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "cache do dono" on public.search_cache;
create policy "cache do dono" on public.search_cache
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.leads, public.search_cache from anon, authenticated;
grant select, insert, update, delete on public.leads, public.search_cache to authenticated;
grant all on public.leads, public.search_cache to service_role;
