# read-document

Lê o Controle de Coleta de Resíduos (foto ou PDF) com Gemini gratuito e devolve os registros estruturados para conferência no frontend. Nada é gravado no banco por esta função.

## Configuração (uma vez)

1. Crie a chave gratuita em https://aistudio.google.com/apikey
2. No Supabase, Edge Functions > Secrets, adicione `GEMINI_API_KEY` com a chave.
3. Implante esta função com o nome `read-document` (mesmo projeto das outras).
4. `ECOTRACK_ALLOWED_EMAILS` já existente continua valendo.

Opcional: `GEMINI_MODEL` para trocar o modelo (padrão `gemini-flash-latest`).
