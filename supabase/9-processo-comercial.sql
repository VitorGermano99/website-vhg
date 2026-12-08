-- ─────────────────────────────────────────────────────────────
--  9-processo-comercial.sql — passos do processo comercial na ficha do CRM
--  VHG Planejamento Financeiro · Supabase
--
--  Rode depois do 7-crm.sql (SQL Editor > New query > cole > Run).
--  Pode ser rodado de novo sem apagar dados.
--
--  Guarda, para cada pessoa do CRM, a data em que cada passo do
--  processo comercial (0 Prospecção … 7 Encerramento) foi concluído:
--  { "0": "2026-12-08", "1": "2026-12-10", ... }
--  As regras de acesso são as mesmas da tabela (só administradores).
-- ─────────────────────────────────────────────────────────────

alter table public.crm_clientes
  add column if not exists processo jsonb not null default '{}'::jsonb;
