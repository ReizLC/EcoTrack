# Auditoria da planilha e piloto PET

## Inventário estrutural

A análise do arquivo Movimentação Diária de Resíduos 2026.xlsx encontrou:
- 55 abas no total.
- 50 abas com pelo menos um bloco mensal com cabeçalho de lançamento.
- 639 blocos mensais detectáveis, incluindo blocos paralelos na mesma aba.
- 02-Lâmpadas possui cinco tabelas paralelas por mês.
- Acompanhamento é uma aba de consolidação com fórmulas, não um destino de lançamentos.

O inventário detalhado em JSON foi gerado fora do repositório para evitar incluir registros operacionais do arquivo original.

## Mapa da aba 27-PET

| Mês | Título | Cabeçalho | Dados | Fim dos dados | Observação |
|---|---:|---:|---:|---:|---|
| Janeiro | 4 | 5 | 6 | 87 | C=Responsável, F=Empilhador, G=MM |
| Fevereiro | 91 | 92 | 93 | 163 | F=Medida, G=Obs., H=C.C |
| Março | 167 | 168 | 169 | 250 | F=Medida, G=Obs., H=C.C |
| Abril | 254 | 255 | 256 | 341 | F=Medida, G=Obs., H=C.C |
| Maio | 345 | 346 | 347 | 430 | C=Empilhador; não há coluna Responsável |
| Junho | 434 | 435 | 436 | 526 | F=Medida, G=Obs., H=C.C |
| Julho | 530 | 531 | 532 | 629 | F=Medida, G=Obs., H=C.C |
| Agosto | 633 | 634 | 635 | 699 | F=Medida, G=Obs., H=C.C |
| Setembro | 702 | 703 | 704 | 804 | F=Medida, G=Obs., H=C.C |
| Outubro | 808 | 809 | 810 | 959 | F=Medida, G=Obs., H=C.C |
| Novembro | 963 | 964 | 965 | 1038 | F=Medida, G=Obs., H=C.C |
| Dezembro | 1042 | 1043 | 1044 | 1098 | F=Medida, G=Obs., H=C.C |

O fim dos dados foi identificado pela linha “Total do mês” de cada bloco. As linhas de total e as fórmulas de consolidação devem permanecer intactas.

## Regra do piloto

O adaptador inicial escreve somente na aba 27-PET. Localiza o mês, lê o cabeçalho daquele mês, escolhe uma linha livre antes do total mensal, grava somente campos existentes e pula células com fórmulas. A coluna PESO recebe o peso líquido calculado no EcoTrack; bruto e tara permanecem no registro do Supabase.

O adaptador usa UUID da movimentação em um log oculto e uma nota na célula da data para permitir reenvio sem duplicação. Ainda não está conectado ao Supabase e não deve ser publicado contra a planilha oficial.
