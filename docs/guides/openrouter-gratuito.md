# IA gratuita no Garimpo

Em **Configurações → IA e modelos**, o Garimpo usa `openrouter/free` por padrão.
Coloque `OPENROUTER_API_KEY` no `.env` local e reinicie o servidor; na Vercel,
configure a mesma variável como secreta e publique novamente. A chave não vai
para o navegador, banco de dados ou exportações.

Use uma chave de inferência; chaves de gerenciamento não chamam modelos. Na
instalação atual foi criada uma chave exclusiva com limite de gasto de US$ 0.
O modelo salvo após o piloto é `inclusionai/ling-3.2-flash:free`, que respondeu
com texto, visão e custo zero no painel local e na Vercel. O roteador continua
disponível, sujeito à capacidade gratuita dos provedores.

O seletor aceita apenas o roteador gratuito e variantes `:free` cujo catálogo
confirme todas as tarifas como zero. Antes de cada inferência o preço é
verificado novamente. O pedido inclui teto zero para entrada, saída, imagens e
requisição, sem fallback pago ou plugins pagos. Catálogo indisponível ou preço
alterado impedem o envio. Uma resposta incompatível bloqueia as próximas
tentativas daquele dia para revisão.

O padrão local é **40 tentativas por dia UTC e 3 canais por lote**, uma chamada
por vez. É possível reduzir os limites nas configurações. A reserva é atômica
no Supabase e vale para painel local e site usando o mesmo banco. Falhas também
contam como tentativas. Esse contador mede apenas o Garimpo; limites do
OpenRouter, uso da chave por outras ferramentas e disponibilidade podem reduzir
a capacidade real. Um erro de limite interrompe o lote sem comprar créditos.

Classificação, análise de títulos, roteiros e palavras para busca usam esse
adaptador. Modelos sem visão podem analisar temas por texto, mas deixam o rosto
indeterminado. Capas sustentam somente uma hipótese de apresentador; não
comprovam o conteúdo completo do vídeo. O idioma do áudio continua separado,
baseado na procedência dos metadados e na revisão manual.

O modo gratuito também desativa chamadas pagas de imagem, áudio e Claude.
Referências, legendas importadas, versões próprias de thumbs e voz local
continuam disponíveis. A gratuidade do LLM não fornece renderização em nuvem:
essa etapa depende do worker de vídeo descrito em `worker-nuvem.md`.

Os registros guardam modelo efetivo, tokens e custo estimado zero; não são
comprovantes de faturamento. A quota gratuita é separada da quota do YouTube e
não redefine o histórico existente. `AI_PROVIDER=anthropic` é uma opção legada
explícita, fora deste modo de teste; nenhuma credencial paga é usada como
fallback automático.

Fontes: https://openrouter.ai/docs/guides/routing/routers/free-router e
https://openrouter.ai/docs/guides/routing/provider-selection.
