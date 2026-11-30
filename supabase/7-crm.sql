-- ─────────────────────────────────────────────────────────────
--  7-crm.sql — CRM do Vitor (aba CRM do painel do admin)
--  VHG Planejamento Financeiro · Supabase
--
--  Rode depois dos arquivos 1 a 6 (SQL Editor > New query > cole o
--  arquivo inteiro > Run). Pode ser rodado de novo sem apagar dados.
--
--  Uma linha por pessoa que passou pelo Vitor: prospecção, fechamento,
--  cliente ativo ou encerrado. Substitui a planilha BASE (abas Base,
--  Demandas Ativas, Oportunidades e Riscos e Análises).
--  Só administradores leem e escrevem. O cliente nunca vê.
-- ─────────────────────────────────────────────────────────────

create table if not exists public.crm_clientes (
  id               uuid primary key default gen_random_uuid(),
  nome             text not null,
  etapa            text not null default 'prospeccao'
                   check (etapa in ('prospeccao', 'fechamento', 'ativo', 'encerrado')),
  ordem            double precision not null default 0,
  telefone         text,
  email            text,
  origem           text,                       -- como conheceu o Vitor (indicação, palestra...)
  user_id          uuid references auth.users (id) on delete set null,  -- conta no site, se tiver
  consultoria      text not null default ''
                   check (consultoria in ('', 'pontual', 'recorrente', 'nao_foi_cliente')),
  -- Perguntas de Sim/Não da planilha
  pagante          boolean not null default false,  -- já pagou alguma coisa
  contato          boolean not null default true,   -- ainda tem contato
  rv               boolean not null default false,  -- renda variável
  mont             text not null default '' check (mont in ('', 'xp', 'btg')),
  seguro           boolean not null default false,
  plan_tec         boolean not null default false,
  carteira         boolean not null default false,  -- tem investimentos (I.R.)
  investors_trust  boolean not null default false,
  consorcio        boolean not null default false,
  risco_nota       text,                       -- observação sobre Investors Trust / Consórcio
  -- Texto livre
  historia         text,                       -- quem é, como chegou, o que aconteceu
  pendencias       jsonb not null default '[]'::jsonb,  -- [{ "texto", "feito", "em" }]
  registro         jsonb not null default '[]'::jsonb,  -- [{ "data", "texto" }]
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);

create index if not exists crm_clientes_etapa on public.crm_clientes (etapa, ordem);

create or replace function public.crm_atualizado_em()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

drop trigger if exists crm_atualizado_em on public.crm_clientes;
create trigger crm_atualizado_em
  before update on public.crm_clientes
  for each row execute function public.crm_atualizado_em();

alter table public.crm_clientes enable row level security;

drop policy if exists "crm: admin lê" on public.crm_clientes;
create policy "crm: admin lê" on public.crm_clientes
  for select to authenticated using (public.is_admin());

drop policy if exists "crm: admin cadastra" on public.crm_clientes;
create policy "crm: admin cadastra" on public.crm_clientes
  for insert to authenticated with check (public.is_admin());

drop policy if exists "crm: admin edita" on public.crm_clientes;
create policy "crm: admin edita" on public.crm_clientes
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "crm: admin apaga" on public.crm_clientes;
create policy "crm: admin apaga" on public.crm_clientes
  for delete to authenticated using (public.is_admin());
