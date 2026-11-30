-- ─────────────────────────────────────────────────────────────
--  8-arquivos.sql — arquivos do cliente (ATAs, curvas, PDFs)
--  VHG Planejamento Financeiro · Supabase
--
--  Rode depois dos arquivos 1 a 7 (SQL Editor > New query > cole o
--  arquivo inteiro > Run). Pode ser rodado de novo sem apagar dados.
--
--  Cria a pasta privada "arquivos" no Storage. Cada cliente tem uma
--  subpasta com o próprio id: o Vitor (admin) envia e apaga; o cliente
--  só vê e baixa o que está na pasta dele.
-- ─────────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit)
values ('arquivos', 'arquivos', false, 20971520)   -- até 20 MB por arquivo
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "arquivos: admin faz tudo" on storage.objects;
create policy "arquivos: admin faz tudo" on storage.objects
  for all to authenticated
  using (bucket_id = 'arquivos' and public.is_admin())
  with check (bucket_id = 'arquivos' and public.is_admin());

drop policy if exists "arquivos: cliente vê os seus" on storage.objects;
create policy "arquivos: cliente vê os seus" on storage.objects
  for select to authenticated
  using (bucket_id = 'arquivos' and (storage.foldername(name))[1] = auth.uid()::text);
