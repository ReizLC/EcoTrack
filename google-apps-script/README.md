# Adaptador Google Sheets — piloto PET

Este primeiro adaptador é limitado à aba **27-PET**. Use somente uma cópia de teste do XLSX importada para Google Sheets; não publique contra a planilha oficial.

## Configuração

1. Importe uma cópia do arquivo para Google Sheets.
2. Abra **Extensões → Apps Script** e substitua o conteúdo de Code.gs pelo arquivo deste diretório.
3. Em **Configurações do projeto → Propriedades do script**, crie `ECOTRACK_SPREADSHEET_ID` com o ID da cópia e `ECOTRACK_WEBHOOK_SECRET` com um segredo longo e aleatório.
4. Implante como Aplicativo da Web, executando como sua conta. O serviço chamador precisa acessar o endpoint e enviar o segredo. Nunca coloque esse segredo no frontend.
5. Teste com um registro fictício e confira linha, fórmulas e totais antes de conectar o Supabase.

## Contrato HTTP

Envie um POST JSON com `secret`, `sheet: "27-PET"` e `movement` contendo `id`, `data_movimentacao` (YYYY-MM-DD), `area`, `unidade`, `peso_liquido` e, opcionalmente, `responsavel`, `empilhador`, `observacao` e `medida`.

A coluna PESO recebe o peso líquido calculado pelo EcoTrack. O XLSX tem uma coluna PESO, não colunas separadas para bruto e tara. O adaptador localiza o mês pelo título, confere os cabeçalhos, respeita a linha Total do mês, ignora campos inexistentes no cabeçalho e não grava sobre fórmulas. Um log oculto `_EcoTrack_Log` evita duplicações pelo UUID.

## Limites

- Somente 27-PET está habilitada.
- Campos não disponíveis no cabeçalho de determinado mês não são forçados em outras colunas.
- A integração deve ser chamada por um serviço server-side (próxima etapa: Supabase Edge Function), nunca diretamente pelo navegador.
- A importação de XLSX para Sheets pode alterar fórmulas e formatação; a cópia precisa ser conferida antes do piloto.
