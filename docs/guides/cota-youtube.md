# Controle de cota do YouTube

O painel **Pesquisa** e o comando `npm run worker -- quota` mostram dois saldos independentes.
O primeiro controla chamadas de busca; o segundo, unidades de consultas gerais. Limites e reservas
ficam em **Configurações → Regras → Cota do YouTube**.

- `dailySearchQuota`: teto diário de `search.list` (padrão 100).
- `searchQuotaReserve`: margem que o Garimpo não usa (padrão 5 buscas).
- `dailyQuota`: teto diário das demais consultas implementadas (padrão 10.000 unidades).
- `quotaReserve`: margem das consultas gerais (padrão 500 unidades).

Os padrões seguem a [documentação do Google](https://developers.google.com/youtube/data/determine_quota_cost),
consultada em 18/11/2026. Os limites efetivos do projeto devem ser verificados no Cloud Console.
Editar uma regra local não aumenta o limite concedido pelo Google. O saldo é uma estimativa das
tentativas registradas pelo Garimpo; outras aplicações que usam o mesmo projeto podem consumir cota.

Uma busca na interface pode precisar de várias páginas, leituras de detalhes e tentativas extras.
Cada página de `search.list` consome uma chamada de busca; leituras de canais, vídeos, playlists e
seções consomem uma unidade geral por chamada. Chamadas com erro também são contabilizadas
conservadoramente, inclusive se um timeout impedir saber se o Google recebeu a requisição.
Consultar resultados já armazenados, salvar favoritos e abrir este indicador não usam a API.

O banco reserva o consumo em uma instrução atômica antes de chamar o Google. Instâncias atualizadas
que compartilham o mesmo banco não conseguem ultrapassar o teto local por concorrência.
Leituras idênticas em andamento, com a mesma chave e parâmetros no mesmo processo/conexão de banco,
compartilham a resposta e a cobrança; isso não é um cache persistente nem uma trava entre processos.

Falhas de rede, HTTP 429, `rateLimitExceeded` e erros 5xx recebem até duas tentativas extras com espera
progressiva. Não bloqueiam o dia inteiro. `quotaExceeded`/`dailyLimitExceeded` bloqueiam somente o
saldo correspondente ao endpoint. O dia usa `America/Los_Angeles`, acompanhando o horário de verão;
a renovação ocorre à meia-noite do Pacífico, não à meia-noite de Brasília.

## Migração do histórico antigo

A tabela antiga `quota_ledger` é mantida sem zerar, editar ou redistribuir seus lançamentos.
Como misturava buscas a 100 unidades com leituras a uma unidade, não existe decomposição exata.
Até a virada do dia, o novo contador soma todo o consumo antigo ao saldo geral e a parte inteira
de `consumo antigo / 100` ao saldo de buscas. São limites superiores conservadores, sinalizados na
interface. Um bloqueio antigo sem causa discriminada bloqueia ambos os saldos naquele dia.
Lançamentos posteriores de processos antigos também são considerados; atualize todos os processos
para que a reserva atômica se aplique a todas as requisições.

Em `discovery_runs`, `units_used` passa a representar unidades gerais e `search_calls_used`, buscas.
Execuções antigas têm `search_calls_used = NULL` e aparecem como “modelo antigo”, sem inventar
uma separação retroativa. O histórico e a migração não fazem chamadas reais ao YouTube.
