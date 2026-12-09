# Adaptador Google Sheets — piloto PET

A integração usa **pull**: o Apps Script consulta o Supabase a cada minuto, grava os registros pendentes e confirma o resultado. Não é necessário publicar Apps Script como Web App.

## Preparação

1. Use uma cópia de teste da planilha importada para Google Sheets; não conecte a planilha oficial antes de validar.
2. Abra Extensões → Apps Script na cópia e substitua Code.gs pelo arquivo deste diretório.
3. Em Configurações do projeto → Propriedades do script, configure:
   - `ECOTRACK_SPREADSHEET_ID`: ID da cópia de teste.
   - `ECOTRACK_SUPABASE_PULL_URL`: `https://vbafveiouctjgfqgbjbv.supabase.co/functions/v1/apps-script-pull`.
   - `ECOTRACK_PULL_SECRET`: token de integração fornecido separadamente.
4. Selecione `installMinuteTrigger` no editor e execute uma vez. Autorize as permissões solicitadas.
5. Verifique a aba 27-PET e a tabela EcoTrack antes de apontar para a planilha oficial.

## Operação

- O acionador busca até 30 movimentações PET pendentes ou com erro por execução.
- O script usa LockService e o log oculto `_EcoTrack_Log` com UUID para evitar duplicação em reexecuções.
- A coluna PESO recebe o peso líquido. Bruto e tara permanecem no Supabase.
- Quando existe coluna Empilhador, ela recebe esse campo. Quando não existe, Empilhador é usado em RESPONSÁVEL somente se Responsável estiver vazio.
- O sistema não grava em linhas preenchidas nem sobre fórmulas e respeita o limite Total do mês.
- A interface atualiza o status periodicamente; o tempo típico de sincronização depende do acionador do Apps Script.
