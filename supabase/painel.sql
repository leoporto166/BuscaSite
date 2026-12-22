-- Painel do gestor: tabelas e funções novas. Só ACRESCENTA: não apaga nem altera dados dos leads.
-- Cole este arquivo inteiro em: Supabase > SQL Editor > New query > Run.
-- Seguro para rodar mais de uma vez. Precisa do supabase/schema.sql já aplicado.

begin;

-- ---------- Funil ----------

-- Por que o lead foi descartado. Vazio = o painel usa a regra padrão (veja painel_funil).
alter table public.leads add column if not exists discard_reason text;
alter table public.leads drop constraint if exists leads_discard_reason_check;
alter table public.leads add constraint leads_discard_reason_check check (discard_reason in ('recusou', 'nao_serve'));

-- Histórico: uma linha para cada mudança de status, com a data. Preenchido sozinho pelo gatilho abaixo.
create table if not exists public.lead_eventos (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  lead_id    bigint not null references public.leads (id) on delete cascade,
  de         text,
  para       text not null,
  criado_em  timestamptz not null default now()
);
create index if not exists idx_lead_eventos_lead on public.lead_eventos (lead_id, criado_em);
create index if not exists idx_lead_eventos_user on public.lead_eventos (user_id);

create or replace function public.registrar_evento_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.lead_eventos (user_id, lead_id, de, para)
  values (new.user_id, new.id, case when tg_op = 'UPDATE' then old.status end, new.status);
  return null;
exception when others then
  -- O histórico nunca pode impedir o BuscaSite de salvar um lead.
  raise warning 'lead_eventos: %', sqlerrm;
  return null;
end $$;
revoke all on function public.registrar_evento_lead() from public, anon, authenticated;

drop trigger if exists leads_evento_insert on public.leads;
create trigger leads_evento_insert after insert on public.leads
  for each row when (new.status <> 'novo') execute function public.registrar_evento_lead();
drop trigger if exists leads_evento_update on public.leads;
create trigger leads_evento_update after update of status on public.leads
  for each row when (old.status is distinct from new.status) execute function public.registrar_evento_lead();

-- Contagens do funil, feitas no banco (sem o limite de 1000 linhas e sem nomes nem telefones).
-- Situação de cada lead chamado:
--   contatado  -> aguardando   | respondeu -> conversando | fechado -> fechou
--   descartado -> recusou, a não ser que o motivo seja 'nao_serve' ou que não tenha canal nem motivo (fica fora da conta)
create or replace function public.painel_funil() returns json
language sql stable security invoker set search_path = '' as $$
  with ev as (
    select lead_id,
      min(criado_em) filter (where de = 'novo' or de is null) as chamado_em,
      min(criado_em) filter (where para in ('respondeu', 'fechado', 'descartado')) as respondeu_em,
      max(criado_em) filter (where para in ('fechado', 'descartado')) as fim_em
    from public.lead_eventos group by lead_id
  ), base as (
    select l.channel as canal, l.category as nicho, l.city as cidade,
      case
        when l.status = 'contatado' then 'aguardando'
        when l.status = 'respondeu' then 'conversando'
        when l.status = 'fechado' then 'fechou'
        when l.discard_reason = 'nao_serve' or (l.discard_reason is null and l.channel is null) then null
        else 'recusou'
      end as situacao,
      ev.chamado_em, ev.respondeu_em, ev.fim_em
    from public.leads l left join ev on ev.lead_id = l.id
    where l.status <> 'novo'
  ), grupos as (
    select canal, nicho, cidade, situacao,
      (chamado_em at time zone 'America/Sao_Paulo')::date as chamado,
      case when situacao <> 'aguardando' then (respondeu_em at time zone 'America/Sao_Paulo')::date end as respondeu,
      case when situacao in ('fechou', 'recusou') then (fim_em at time zone 'America/Sao_Paulo')::date end as fim,
      count(*)::int as n
    from base where situacao is not null
    group by 1, 2, 3, 4, 5, 6, 7
  )
  select json_build_object(
    'grupos', coalesce((select json_agg(g) from grupos g), '[]'::json),
    'status', coalesce((select json_object_agg(status, n) from (select status, count(*)::int as n from public.leads group by status) s), '{}'::json),
    'fora', (select count(*)::int from base where situacao is null),
    'desde', (select (min(criado_em) at time zone 'America/Sao_Paulo')::date from public.lead_eventos)
  );
$$;

-- ---------- Finanças ----------

create table if not exists public.clientes (
  id                 bigint generated always as identity primary key,
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nome               text not null check (char_length(nome) between 1 and 120),
  contato            text check (char_length(contato) <= 120),
  telefone           text check (char_length(telefone) <= 40),
  servico            text check (char_length(servico) <= 120),
  situacao           text not null default 'ativo' check (situacao in ('ativo', 'pausado', 'encerrado')),
  recorrente         boolean not null default false,
  valor_mensal       numeric(10, 2) check (valor_mensal > 0),
  dia_vencimento     smallint check (dia_vencimento between 1 and 31),
  recorrencia_inicio date,
  observacoes        text check (char_length(observacoes) <= 2000),
  criado_em          timestamptz not null default now(),
  constraint clientes_id_user_key unique (id, user_id),
  constraint clientes_recorrencia_completa check (
    not recorrente or (valor_mensal is not null and dia_vencimento is not null and recorrencia_inicio is not null))
);
create index if not exists idx_clientes_user on public.clientes (user_id);

-- Tudo o que o cliente paga ou vai pagar. Sem pago_em = em aberto; vencimento no passado = atrasada.
create table if not exists public.cobrancas (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  cliente_id  bigint not null,
  tipo        text not null default 'servico' check (tipo in ('servico', 'mensalidade', 'outro')),
  descricao   text not null check (char_length(descricao) between 1 and 160),
  valor       numeric(10, 2) not null check (valor > 0),
  vencimento  date not null,
  pago_em     date,
  forma       text check (forma in ('pix', 'cartao', 'dinheiro', 'boleto', 'transferencia', 'outro')),
  competencia date, -- mês da mensalidade (sempre dia 1); vazio nas outras cobranças
  cancelada   boolean not null default false, -- mensalidade excluída: fica marcada para não ser criada de novo
  criado_em   timestamptz not null default now(),
  constraint cobrancas_cliente_fk foreign key (cliente_id, user_id) references public.clientes (id, user_id) on delete cascade,
  constraint cobrancas_competencia_key unique (cliente_id, competencia)
);
create index if not exists idx_cobrancas_user_venc on public.cobrancas (user_id, vencimento);

-- Cria as mensalidades que faltam, até 31 dias à frente. Pode ser chamada quantas vezes for: não repete.
-- Dia 29, 30 ou 31 vira o último dia nos meses mais curtos.
create or replace function public.painel_gerar_mensalidades() returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  criadas integer;
begin
  insert into public.cobrancas (user_id, cliente_id, tipo, descricao, valor, vencimento, competencia)
  select c.user_id, c.id, 'mensalidade', 'Mensalidade ' || to_char(m.mes, 'MM/YYYY'), c.valor_mensal, v.dia, m.mes
  from public.clientes c
  cross join lateral (
    select g::date as mes
    from generate_series(date_trunc('month', c.recorrencia_inicio::timestamp), date_trunc('month', (hoje + 31)::timestamp), interval '1 month') g
  ) m
  cross join lateral (
    select least(m.mes + (c.dia_vencimento - 1), (m.mes + interval '1 month - 1 day')::date) as dia
  ) v
  where c.recorrente and c.situacao = 'ativo' and c.user_id = (select auth.uid())
    and v.dia >= c.recorrencia_inicio and v.dia <= hoje + 31
  on conflict (cliente_id, competencia) do nothing;
  get diagnostics criadas = row_count;
  return criadas;
end $$;

-- Quando a mensalidade foi cancelada (só para mostrar no painel).
alter table public.clientes add column if not exists cancelado_em date;

-- ---------- Gastos da empresa ----------

-- Gasto que se repete todo mês ou todo ano, sempre no dia da data de início.
create table if not exists public.gastos_fixos (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  descricao  text not null check (char_length(descricao) between 1 and 160),
  categoria  text not null default 'outro' check (char_length(categoria) between 1 and 40),
  valor      numeric(10, 2) not null check (valor > 0),
  periodo    text not null default 'mensal' check (periodo in ('mensal', 'anual')),
  inicio     date not null,
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now(),
  constraint gastos_fixos_id_user_key unique (id, user_id)
);
create index if not exists idx_gastos_fixos_user on public.gastos_fixos (user_id);

-- Cada gasto, avulso ou criado a partir de um fixo. Sem pago_em = ainda não foi pago.
create table if not exists public.gastos (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  fixo_id     bigint,
  descricao   text not null check (char_length(descricao) between 1 and 160),
  categoria   text not null default 'outro' check (char_length(categoria) between 1 and 40),
  valor       numeric(10, 2) not null check (valor > 0),
  vencimento  date not null,
  pago_em     date,
  competencia date, -- mês do gasto fixo (sempre dia 1); vazio nos avulsos
  cancelada   boolean not null default false, -- excluído: fica marcado para não ser criado de novo
  criado_em   timestamptz not null default now(),
  -- Apagar o gasto fixo não apaga o que já foi pago.
  constraint gastos_fixo_fk foreign key (fixo_id, user_id) references public.gastos_fixos (id, user_id) on delete set null (fixo_id),
  constraint gastos_competencia_key unique (fixo_id, competencia)
);
create index if not exists idx_gastos_user_venc on public.gastos (user_id, vencimento);

-- Lança os gastos fixos que faltam, até 31 dias à frente. Não repete.
create or replace function public.painel_gerar_gastos() returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  criados integer;
begin
  insert into public.gastos (user_id, fixo_id, descricao, categoria, valor, vencimento, competencia)
  select f.user_id, f.id, f.descricao, f.categoria, f.valor, v.dia, date_trunc('month', v.dia::timestamp)::date
  from public.gastos_fixos f
  cross join lateral generate_series(0, (extract(year from age(hoje + 31, f.inicio)) * 12 + extract(month from age(hoje + 31, f.inicio)))::int + 1,
    case f.periodo when 'anual' then 12 else 1 end) k
  cross join lateral (select (f.inicio + make_interval(months => k))::date as dia) v
  where f.ativo and f.user_id = (select auth.uid()) and v.dia <= hoje + 31
  on conflict (fixo_id, competencia) do nothing;
  get diagnostics criados = row_count;
  return criados;
end $$;

-- ---------- Segurança: cada usuário só enxerga as próprias linhas; visitante sem login não acessa nada ----------

alter table public.lead_eventos enable row level security;
alter table public.clientes enable row level security;
alter table public.cobrancas enable row level security;
alter table public.gastos_fixos enable row level security;
alter table public.gastos enable row level security;

drop policy if exists "eventos do dono" on public.lead_eventos;
create policy "eventos do dono" on public.lead_eventos
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "clientes do dono" on public.clientes;
create policy "clientes do dono" on public.clientes
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "cobrancas do dono" on public.cobrancas;
create policy "cobrancas do dono" on public.cobrancas
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "gastos fixos do dono" on public.gastos_fixos;
create policy "gastos fixos do dono" on public.gastos_fixos
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "gastos do dono" on public.gastos;
create policy "gastos do dono" on public.gastos
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.lead_eventos, public.clientes, public.cobrancas, public.gastos_fixos, public.gastos from anon, authenticated;
grant select on public.lead_eventos to authenticated; -- só o gatilho escreve no histórico
grant select, insert, update, delete on public.clientes, public.cobrancas, public.gastos_fixos, public.gastos to authenticated;
grant all on public.lead_eventos, public.clientes, public.cobrancas, public.gastos_fixos, public.gastos to service_role;

revoke all on function public.painel_funil(), public.painel_gerar_mensalidades(), public.painel_gerar_gastos() from public, anon;
grant execute on function public.painel_funil(), public.painel_gerar_mensalidades(), public.painel_gerar_gastos() to authenticated;

commit;
