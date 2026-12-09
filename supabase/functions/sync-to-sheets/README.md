# Supabase Edge Function — sync-to-sheets

Valida a sessão Supabase Auth e a allowlist `ECOTRACK_ALLOWED_EMAILS`, verifica se a movimentação existe, é PET e possui peso líquido. Não acessa o Google Sheets diretamente: garante que a movimentação permaneça na fila (status pendente) para o Apps Script buscar pelo acionador de minuto.

A função usa o cliente administrativo somente após validar o usuário. O endpoint do Apps Script e o segredo de integração não são armazenados no frontend nem nesta função.

A confirmação da gravação é feita pela função irmã `apps-script-pull`, que autentica o token de integração e executa as operações `pull`, `complete` e `fail`.
