# Estado atual do schema EcoTrack

O schema foi atualizado diretamente no projeto Supabase EcoTrack (ref: vbafveiouctjgfqgbjbv), em 06/12/2026.

## Alterações aplicadas e verificadas

- responsavel agora aceita NULL, pois o campo é opcional no formulário.
- status_envio foi criado com default pendente e valores permitidos pendente, enviado ou erro.
- enviado_em registra quando a sincronização com a planilha foi concluída.
- tentativas_envio registra tentativas de sincronização.
- sheet_aba e sheet_linha guardam o destino confirmado na planilha.
- erro_envio guarda a última falha para diagnóstico.
- Índice criado em status_envio, data_movimentacao DESC.

## Segurança mantida

A tabela continua com RLS habilitado e sem políticas. Não foi concedido acesso público nem desativado RLS. A função de sincronização planejada usa autenticação de usuário e uma allowlist antes de usar o cliente administrativo.

## SQL aplicado

~~~sql
alter table public.movimentacoes
  alter column responsavel drop not null,
  add column if not exists status_envio text not null default 'pendente',
  add column if not exists enviado_em timestamptz,
  add column if not exists tentativas_envio integer not null default 0,
  add column if not exists sheet_aba text,
  add column if not exists sheet_linha integer,
  add column if not exists erro_envio text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'movimentacoes_status_envio_check'
      and conrelid = 'public.movimentacoes'::regclass
  ) then
    alter table public.movimentacoes
      add constraint movimentacoes_status_envio_check
      check (status_envio in ('pendente','enviado','erro'));
  end if;
end $$;

create index if not exists movimentacoes_status_envio_idx
  on public.movimentacoes (status_envio, data_movimentacao desc);
~~~

A constraint foi adicionada com verificação prévia de existência; não reaplicar cegamente em outro banco.
