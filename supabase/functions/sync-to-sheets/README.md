# Supabase Edge Function — sync-to-sheets

A função recebe o UUID de uma movimentação, valida o JWT do usuário com Supabase Auth, confere uma allowlist de e-mails e lê o registro no Supabase usando o cliente administrativo somente depois da autorização. A primeira versão sincroniza exclusivamente o material PET para a aba 27-PET.

## Secrets necessários no projeto Supabase

- ECOTRACK_ALLOWED_EMAILS — lista de e-mails autorizados, separados por vírgula.
- ECOTRACK_APPS_SCRIPT_URL — URL do Web App do Apps Script.
- ECOTRACK_APPS_SCRIPT_SECRET — mesmo segredo configurado nas propriedades do Apps Script.

A função usa as variáveis SUPABASE_URL e chaves provisionadas automaticamente pelo ambiente Supabase através de @supabase/server. Não inserir chaves secretas no frontend.

## Chamada

POST para /functions/v1/sync-to-sheets com o JWT do usuário e JSON:
{"movement_id":"UUID"}

A função só deve ser implantada depois de configurar os três secrets e criar o login/autorização do EcoTrack. verify_jwt deve permanecer habilitado.
