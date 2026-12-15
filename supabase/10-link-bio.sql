-- ─────────────────────────────────────────────────────────────
--  10-link-bio.sql — contador da página "link na bio" (links.html)
--  VHG Planejamento Financeiro · Supabase
--
--  Rode depois dos arquivos 1 a 9 (SQL Editor > New query > cole o
--  arquivo inteiro > Run). Pode ser rodado de novo sem apagar dados.
--
--  Cada acesso à página e cada clique num botão vira uma linha aqui.
--  Não guarda nome, e-mail nem IP: só um código aleatório do navegador
--  (para contar pessoas diferentes), a origem (ex.: instagram) e se
--  foi celular ou computador. Qualquer visitante pode registrar, mas
--  só o admin consegue ler.
-- ─────────────────────────────────────────────────────────────

create table if not exists public.link_eventos (
  id          bigint generated always as identity primary key,
  criado_em   timestamptz not null default now(),
  tipo        text not null check (tipo in ('visita', 'clique')),
  link        text check (link is null or char_length(link) <= 40),
  visitante   text check (visitante is null or char_length(visitante) <= 40),
  origem      text check (origem is null or char_length(origem) <= 40),
  dispositivo text check (dispositivo is null or dispositivo in ('celular', 'computador'))
);

create index if not exists link_eventos_criado_em_idx on public.link_eventos (criado_em desc);

alter table public.link_eventos enable row level security;

-- Qualquer visitante registra um evento (sem escolher a data), mas não lê nada.
drop policy if exists "link: qualquer um registra" on public.link_eventos;
create policy "link: qualquer um registra" on public.link_eventos
  for insert to anon, authenticated
  with check (criado_em > now() - interval '1 minute' and criado_em < now() + interval '1 minute');

drop policy if exists "link: admin lê" on public.link_eventos;
create policy "link: admin lê" on public.link_eventos
  for select to authenticated using (public.is_admin());

drop policy if exists "link: admin apaga" on public.link_eventos;
create policy "link: admin apaga" on public.link_eventos
  for delete to authenticated using (public.is_admin());

-- Resumo para a aba "Link na bio" do admin (já somado no banco,
-- para não precisar baixar milhares de linhas).
create or replace function public.link_resumo(desde timestamptz)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'só administradores';
  end if;
  return json_build_object(
    'visitas',  (select count(*) from link_eventos where tipo = 'visita' and criado_em >= desde),
    'pessoas',  (select count(distinct visitante) from link_eventos where tipo = 'visita' and criado_em >= desde),
    'cliques',  (select count(*) from link_eventos where tipo = 'clique' and criado_em >= desde),
    'quem_clicou', (select count(distinct visitante) from link_eventos where tipo = 'clique' and criado_em >= desde),
    'por_dia', coalesce((
      select json_agg(d order by d.dia) from (
        select (criado_em at time zone 'America/Sao_Paulo')::date as dia,
               count(*) filter (where tipo = 'visita') as visitas,
               count(*) filter (where tipo = 'clique') as cliques
        from link_eventos where criado_em >= desde group by 1
      ) d), '[]'::json),
    'por_link', coalesce((
      select json_agg(l order by l.cliques desc) from (
        select link, count(*) as cliques from link_eventos
        where tipo = 'clique' and criado_em >= desde group by link
      ) l), '[]'::json),
    'por_origem', coalesce((
      select json_agg(o order by o.visitas desc) from (
        select coalesce(origem, 'direto') as origem, count(*) as visitas from link_eventos
        where tipo = 'visita' and criado_em >= desde group by 1
      ) o), '[]'::json),
    'por_dispositivo', coalesce((
      select json_agg(x) from (
        select coalesce(dispositivo, 'computador') as dispositivo, count(*) as visitas from link_eventos
        where tipo = 'visita' and criado_em >= desde group by 1
      ) x), '[]'::json)
  );
end;
$$;

revoke all on function public.link_resumo(timestamptz) from public, anon;
grant execute on function public.link_resumo(timestamptz) to authenticated;
