# Nexlev → Garimpo: diagnóstico para uso pessoal

Data de referência: **18/11/2026 — America/Sao_Paulo**. Escopo: análise do produto e plano de implementação; nenhuma alteração no aplicativo, contratação, conexão de conta ou coleta paga foi realizada.

## 1. Conclusão principal

O Garimpo já tem uma base funcional de pesquisa, comparação de vídeos, favoritos, snapshots, radar, classificação, moldes, ferramentas de produção e MCP. O principal gargalo para a sua pergunta — “quero criar um canal faceless em inglês e ainda não sei o nicho” — é a cobertura classificada e a transformação dos dados em recomendações sustentadas por exemplos.

A consulta de produção retornou **172 canais, 4.860 vídeos, 1 canal classificado como faceless e 1 nicho registrado**. No recorte de longos em inglês, faceless, últimos 90 dias, retornaram **11 vídeos**. Não são onze nichos nem onze canais independentes. Esses números são um retrato da sua base no momento da auditoria; não medem o mercado inteiro. A interface atual oferece seis temas editoriais, e a associação de exemplos usa expressões sobre títulos/nicho, dentro de uma amostra de até 100 vídeos.

Portanto, acrescentar mais abas não resolve a recomendação. Primeiro precisamos ampliar e classificar a base, separar descoberta de acompanhamento e gerar agrupamentos com evidências. Depois vêm enriquecimentos como similaridade visual, geografia estimada e análise multimodal.

## 2. O que foi e o que não foi auditado

**Observado:** navegação em páginas públicas, redirecionamento do dashboard para autenticação em uma sessão isolada, demonstrações oficiais de telas, fontes renderizadas nas páginas públicas, documentação técnica publicada, código atual do Garimpo e endpoints GET autenticados do Garimpo em produção. O corpus oficial de 56 páginas foi indexado; as famílias relevantes de pesquisa, análise, similaridade, biblioteca, thumbnails, conteúdo, integrações e acesso foram examinadas.

**Limite:** o controle da sua aba logada falhou com erro de inicialização do ambiente de navegação. Não foi possível percorrer sua conta, abrir todos os menus pagos, submeter buscas autenticadas ou testar o comportamento real dos modelos do Nexlev. Não classifico essas ações como realizadas. O dashboard público redirecionou para `/auth?callback_url=/`.

**Importante para a leitura:** “Documentado pelo Nexlev” significa contrato ou recurso anunciado/publicado; “demonstrado” significa visível em imagem oficial; “existe no Garimpo” significa verificado em código e, quando indicado, em endpoint. Isso não equivale a comprovar precisão de estimativas ou funcionamento de cada recurso pago. As imagens do guia de maio de 2025 são históricas; não são prova da interface atual da sua conta.

Fontes principais: [produto](https://www.nexlev.io/niche-finder), [documentação](https://docs.nexlev.io/), [guia do painel](https://www.nexlev.io/nexlev-niche-finder-guide), [guia da extensão](https://www.nexlev.io/nexlev-chrome-extension-guide).

## 3. Como o Nexlev organiza o trabalho

A documentação apresenta descoberta de canais longos/Shorts e faceless, buscas por intenção, vídeos fora da curva, acompanhamento, análises, semelhantes, biblioteca e ferramentas de criação. Os contratos publicados expõem operações de leitura, criação de imagens, armazenamento na biblioteca e trabalhos assíncronos. Isso exige separar permissões de pesquisa das ações que escrevem ou custam créditos; não assumir que todo MCP é somente leitura. [Catálogo](https://docs.nexlev.io/docs/mcp/quickstart), [biblioteca](https://docs.nexlev.io/docs/mcp/swipefile), [Thumbnail Lab](https://docs.nexlev.io/docs/mcp/thumbnail-lab).

O fluxo útil para você é: **descobrir uma oportunidade → verificar canais e vídeos → comparar → guardar evidências → definir uma abordagem original → produzir → acompanhar resultados**. Para uso pessoal, não precisamos reproduzir planos comerciais, checkout, afiliados, cursos, times ou identidade visual do Nexlev.

### Descoberta e nichos

Há ferramentas distintas para pesquisar canais, verificar faceless e consultar descobertas recentes. O feed das últimas descobertas não equivale à pesquisa por tema. O contrato de canal aceita combinações de características como idade, frequência, tamanho, formato e sinais enriquecidos. Não basta copiar esses controles: cada um precisa de uma fonte e de um estado desconhecido. [Pesquisa](https://docs.nexlev.io/docs/mcp/channel-search), [faceless](https://docs.nexlev.io/docs/mcp/faceless-channels).

Para o Garimpo, proponho uma entrada **“Quero criar um canal”** com idioma, restrições e preferência de produção; tema opcional. A saída deve ser um conjunto diverso de oportunidades. Cada cartão terá tema/subnicho, formato de produção, por que estudar, quantidade de canais independentes, vídeos de exemplo, tendência observada, dificuldade editorial, confiança e data. “Ideia editorial”, “sinal encontrado” e “oportunidade validada na amostra” precisam ser rótulos diferentes.

### Análises e dinheiro

O Nexlev documenta métricas, evolução, divisão de formatos, comparações de canais, monetização e estimativas geográficas/financeiras. Os mecanismos e a precisão dessas estimativas não ficaram auditáveis nesta sessão. [Métricas](https://docs.nexlev.io/docs/mcp/channel-analytics), [comparação](https://docs.nexlev.io/docs/mcp/batch-channel-metrics), [geografia/receita](https://docs.nexlev.io/docs/mcp/geography-revenue), [monetização](https://docs.nexlev.io/docs/mcp/monetization).

No Garimpo, separar três camadas: dado público observado; inferência de fornecedor/modelo; dado privado dos seus canais autorizados por OAuth. Não transformar país declarado do canal em país da audiência. Não transformar anúncio observado, inscritos ou views em confirmação de receita. Inglês não determina RPM nem moeda de pagamento. Relatórios privados oficiais referem-se aos canais do usuário autenticado/autorizado. [YouTube Analytics](https://developers.google.com/youtube/analytics/reference/reports/query).

### Semelhantes, conteúdo e thumbnails

O Nexlev documenta trabalhos de semelhantes com profundidade, busca visual por miniaturas, transcrições, análise visual de vídeos e extração de frames. [Canais semelhantes](https://docs.nexlev.io/docs/mcp/similar-channel), [miniaturas](https://docs.nexlev.io/docs/mcp/similar-thumbnails), [conteúdo](https://docs.nexlev.io/docs/mcp/video-content), [análise visual](https://docs.nexlev.io/docs/mcp/visual-video-analysis), [frames](https://docs.nexlev.io/docs/mcp/video-frame-extraction).

O Garimpo usa TF-IDF local para canais semelhantes; buscas de vídeos/miniaturas abertas a partir dos cartões usam texto do tema. Isso é útil, mas diferente de similaridade visual. Precisamos de embeddings de texto e imagem, índice de vizinhos, candidatos diversificados e exemplos explicativos. O laboratório de thumbnails precisa de histórico persistente, edição iterativa e variantes; a geração por referência já existente deve ser reaproveitada.

## 4. Inventário comparativo de 42 capacidades

A granularidade abaixo é uma escolha de auditoria, não uma contagem oficial do Nexlev. “Parcial” pode significar que o núcleo já existe, mas falta cobertura, fonte, automação ou integração. Não é uma pontuação percentual de paridade.

### 01. Recomendar nichos sem palavra-chave

**Área:** Descoberta · **Garimpo:** Parcial · **Prioridade:** P0 · **Esforço relativo:** M

Seis temas editoriais; gerar candidatos por agrupamento e evidências, diversificar canais e explicar por que estudar.

Dependência: Dados + IA. Evidência local: `apps/web/src/research/ChannelIdeas.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/niche-overview).

### 02. Feed de canais recém-descobertos

**Área:** Descoberta · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Separar descoberta de publicação; executar fila incremental e mostrar data, origem e motivo de entrada.

Dependência: Coleta. Evidência local: `apps/worker/src/jobs/radar.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/faceless-channels).

### 03. Pesquisa semântica por intenção

**Área:** Descoberta · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Converter pedido livre em filtros revisáveis e combinar busca lexical com similaridade multilíngue.

Dependência: Embeddings. Evidência local: `apps/worker/src/server/research.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/channel-search).

### 04. Filtros avançados de canal

**Área:** Descoberta · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Acrescentar média por formato, frequência, duração e infantil; filtros de receita exigem fonte identificada.

Dependência: Dados. Evidência local: `apps/web/src/research/Filters.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/channel-search).

### 05. Separação longos e Shorts

**Área:** Descoberta · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Garimpo usa duração até 180 s; registrar também orientação/evidência e permitir correção.

Dependência: Formato. Evidência local: `packages/core/src/metrics.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/short-vs-long-views).

### 06. Faceless e conteúdo gerado por IA

**Área:** Descoberta · **Garimpo:** Parcial · **Prioridade:** P0 · **Esforço relativo:** G

Distinguir apresentador recorrente de rostos ilustrativos; amostrar vídeo, guardar evidências, versão e confiança.

Dependência: Classificação. Evidência local: `apps/worker/src/jobs/classify.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/faceless-channels).

### 07. Idioma efetivo da narração

**Área:** Descoberta · **Garimpo:** Parcial · **Prioridade:** P0 · **Esforço relativo:** M

Metadados não cobrem tudo; usar fallback de amostra de áudio com consentimento de custo e status incerto.

Dependência: Áudio. Evidência local: `apps/worker/src/jobs/channel-signals.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/channel-search).

### 08. Novidades em buscas salvas

**Área:** Descoberta · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Critérios persistem, mas o radar é único e parcial. Executar múltiplas buscas em fila e detectar novas entradas.

Dependência: Agendamento. Evidência local: `apps/web/src/research/QuickSearch.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/trending-videos).

### 09. Volume e tendência de palavras-chave

**Área:** Descoberta · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** G

Contagem em títulos é presença na amostra. Integrar fornecedor de demanda ou manter proxy explicitamente rotulado.

Dependência: Provedor. Evidência local: `apps/web/src/research/KeywordPanel.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/youtube-tools).

### 10. Clusters, subnichos e concorrência

**Área:** Descoberta · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** G

A base tem um nicho. Agrupar semanticamente; medir concentração e canais novos sem prometer prever saturação.

Dependência: Embeddings. Evidência local: `apps/web/src/pages/Niches.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/niche-overview).

### 11. Métricas públicas e melhores vídeos

**Área:** Análise · **Garimpo:** Existe · **Prioridade:** P1 · **Esforço relativo:** P

Reutilizar cartões e análise de canal; uniformizar período, população, formatos e data da coleta.

Dependência: Histórico. Evidência local: `apps/web/src/pages/Channel.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/channel-analytics).

### 12. Evolução diária de inscritos e views

**Área:** Análise · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Existe infraestrutura de snapshots. Melhorar cobertura, frequência e explicitar histórico ausente.

Dependência: Snapshots. Evidência local: `packages/core/src/metrics.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/daily-analytics).

### 13. Tracker das últimas 48 horas

**Área:** Análise · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** G

Snapshots frequentes permitem variação observada; não equivalem ao realtime privado do YouTube Studio.

Dependência: Coleta contínua. Evidência local: `apps/worker/src/jobs/refresh.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/daily-analytics).

### 14. Comparação de vários canais

**Área:** Análise · **Garimpo:** Ausente · **Prioridade:** P1 · **Esforço relativo:** M

Já há comparação de 2–3 vídeos. Criar comparação de canais com o mesmo período e métricas disponíveis.

Dependência: UI + API. Evidência local: `apps/web/src/research/SelectionPanel.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/batch-channel-metrics).

### 15. Receita, RPM e geografia de terceiros

**Área:** Análise · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** G

Não há esses dados no Garimpo. Contratar fonte ou exibir cenários; país declarado não é país da audiência.

Dependência: Provedor. Evidência local: `apps/web/src/pages/Channel.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/geography-revenue).

### 16. Sinal de monetização por canal/vídeo

**Área:** Análise · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** M

Registrar fonte, data e estado indeterminado; anúncio ou limiar de inscritos não confirma receita do criador.

Dependência: Provedor. Evidência local: `apps/worker/src/jobs/channel-signals.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/monetization).

### 17. Dados reais dos seus canais

**Área:** Análise · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** G

Conectar contas próprias, armazenar tokens protegidos e sincronizar relatórios autorizados de receita e público.

Dependência: OAuth YouTube. Evidência local: `apps/worker/src/server/cloud.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/personal-channel-analytics).

### 18. Estratégia e oportunidade por canal

**Área:** Análise · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Transformar sinais existentes em diagnóstico com citações a vídeos, hipótese, risco e plano original.

Dependência: IA + Evidência. Evidência local: `apps/web/src/pages/Channel.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/niche-overview).

### 19. Canais semelhantes e busca profunda

**Área:** Semelhança · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** G

TF-IDF local já existe. Ampliar corpus, embeddings e níveis de busca com jobs, sem prometer mesmo algoritmo.

Dependência: Índice + Fila. Evidência local: `apps/worker/src/jobs/similar.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/similar-channel).

### 20. Vídeos semelhantes por conteúdo

**Área:** Semelhança · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Hoje abre busca por palavras do título. Indexar descrições e transcrições para vizinhos semânticos.

Dependência: Embeddings. Evidência local: `apps/web/src/research/ResultCard.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/similar-videos).

### 21. Miniaturas visualmente semelhantes

**Área:** Semelhança · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** G

A busca atual usa tema textual. Criar embeddings de imagem, índice vetorial e resultados com evidência visual.

Dependência: Índice visual. Evidência local: `apps/web/src/research/ResultCard.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/similar-thumbnails).

### 22. Salvar vídeos/canais e coleções

**Área:** Biblioteca · **Garimpo:** Existe · **Prioridade:** P1 · **Esforço relativo:** P

Já há snapshots de métricas, lote e coleções. Unificar favoritos e pastas acompanhadas em uma biblioteca.

Dependência: UX. Evidência local: `apps/web/src/Bookmarks.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/swipefile).

### 23. Notas, tags, thumbs e trechos salvos

**Área:** Biblioteca · **Garimpo:** Parcial · **Prioridade:** P2 · **Esforço relativo:** M

Há notas por canal. Criar itens de pesquisa tipados com tags, trechos e procedência para todo o projeto.

Dependência: Modelo de dados. Evidência local: `apps/web/src/Bookmarks.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/swipefile).

### 24. Insights de uma coleção

**Área:** Biblioteca · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** M

Agregar formatos, temas, duração, padrões visuais e outliers por coleção sem contar vídeos duplicados.

Dependência: Agregação + IA. Evidência local: `apps/worker/src/server/bookmarks.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/swipefile).

### 25. Exportação de pesquisa

**Área:** Biblioteca · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** P

CSV existe. Acrescentar JSON e exportação com filtros, universo, data, fonte e métricas desconhecidas.

Dependência: API. Evidência local: `apps/web/src/research/KeywordPanel.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/youtube-tools).

### 26. Transcrição com tempo e lote

**Área:** Conteúdo · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Extensão importa legendas e API transcreve áudio. Criar fila, idioma, segmentos e falhas por vídeo.

Dependência: Legendas + ASR. Evidência local: `apps/web/src/pages/Production.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/video-content).

### 27. Resumo, capítulos e estrutura de roteiro

**Área:** Conteúdo · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Editor e moldes existem; gerar análise estrutural com timestamps e proposta original a partir da referência.

Dependência: IA. Evidência local: `apps/web/src/pages/Molds.tsx`. [Referência externa](https://docs.nexlev.io/docs/mcp/video-content).

### 28. Laboratório de thumbnails

**Área:** Conteúdo · **Garimpo:** Parcial · **Prioridade:** P2 · **Esforço relativo:** G

Geração por uma referência existe. Acrescentar histórico, edição iterativa, variantes, formatos e limite de gasto.

Dependência: IA + Storage. Evidência local: `apps/worker/src/ai/production.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/thumbnail-lab).

### 29. Análise visual do vídeo

**Área:** Conteúdo · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** G

Interpretar hook, ritmo, legendas e enquadramentos a partir de frames com timestamps.

Dependência: Worker + Visão. Evidência local: `apps/worker/src/studio/runner.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/visual-video-analysis).

### 30. Extração de frames e colagens

**Área:** Conteúdo · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** M

Separar obtenção autorizada, extração e análise; jobs persistentes, limites de duração e storage.

Dependência: Worker + FFmpeg. Evidência local: `apps/worker/src/studio/routes.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/video-frame-extraction).

### 31. Métricas e filtros dentro do YouTube

**Área:** Extensão · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Já há painéis, badges, filtros e transcrição. Sincronizar estado/login com nuvem e tratar SPA/Shorts.

Dependência: Extensão. Evidência local: `apps/extension/src/content/index.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/youtube-tools).

### 32. Canais parecidos e swipefile no navegador

**Área:** Extensão · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Unificar salvar referências e abrir semelhantes com o mesmo projeto/filtros do painel.

Dependência: API + Biblioteca. Evidência local: `apps/extension/src/content/panels.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/swipefile).

### 33. Prévia de título/thumb no feed

**Área:** Extensão · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** M

Simular seu cartão na home para comparação visual; não chamar isso de teste real de CTR.

Dependência: Extensão. Evidência local: `apps/extension/src/content/panels.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/thumbnail-lab).

### 34. Screenshot e cópia da miniatura

**Área:** Extensão · **Garimpo:** Parcial · **Prioridade:** P2 · **Esforço relativo:** P

Há link de capa e cópia de título. Acrescentar captura de frame e cópia/baixar imagem com permissões mínimas.

Dependência: Extensão. Evidência local: `apps/extension/src/content/panels.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/video-frame-extraction).

### 35. MCP de pesquisa

**Área:** Integrações · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** M

Garimpo expõe seis ferramentas de leitura. Ampliar apenas tarefas úteis, com schemas e proveniência.

Dependência: Contratos de ferramentas. Evidência local: `apps/worker/src/mcp/tools.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/quickstart).

### 36. MCP de criação e biblioteca

**Área:** Integrações · **Garimpo:** Ausente · **Prioridade:** P2 · **Esforço relativo:** M

Separar leitura de escrita; salvar referências e gerar capas com confirmação de custo e rastreabilidade.

Dependência: Escopos + Jobs. Evidência local: `apps/worker/src/mcp/tools.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/swipefile).

### 37. REST e automações n8n

**Área:** Integrações · **Garimpo:** Parcial · **Prioridade:** P2 · **Esforço relativo:** M

Rotas internas existem; criar API versionada, tokens de escopo, jobs, webhooks e exemplos pessoais.

Dependência: API pública autenticada. Evidência local: `apps/worker/src/server/app.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/youtube-tools).

### 38. Patrocínios, afiliados e produtos

**Área:** Inteligência · **Garimpo:** Ausente · **Prioridade:** P3 · **Esforço relativo:** G

Analisar descrições/links com citações e distinguir promoção observada de receita comprovada.

Dependência: Extração + Provedor. Evidência local: `apps/worker/src/jobs/channel-signals.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/channel-promotions).

### 39. Redes CMS e associação a canais

**Área:** Inteligência · **Garimpo:** Ausente · **Prioridade:** P3 · **Esforço relativo:** G

Nexlev documenta base própria/fallback. Não tratar como dado disponível pela chave pública do YouTube.

Dependência: Dados especializados. Evidência local: `apps/worker/src/youtube/client.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/cms-networks).

### 40. Cota, cache e reserva concorrente

**Área:** Infraestrutura · **Garimpo:** Parcial · **Prioridade:** P0 · **Esforço relativo:** M

Revisar buckets atuais do Google, separar contadores e fazer reserva atômica; deduplicar buscas e cachear.

Dependência: Backend. Evidência local: `apps/worker/src/youtube/quota.ts`. [Referência externa](https://developers.google.com/youtube/data/determine_quota_cost).

### 41. Renderização em nuvem independente do PC

**Área:** Infraestrutura · **Garimpo:** Ausente na nuvem · **Prioridade:** P2 · **Esforço relativo:** G

Vercel serve site/API, mas /api/studio retorna enabled=false. Usar worker durável e objetos, mantendo editor.

Dependência: Worker + Storage. Evidência local: `apps/worker/src/studio/routes.ts`. [Referência externa](https://garimpo-youtube-hazel.vercel.app/).

### 42. Agendamento de várias pesquisas e alertas

**Área:** Infraestrutura · **Garimpo:** Parcial · **Prioridade:** P1 · **Esforço relativo:** G

Cron diário e radar único existem. Adicionar watchlists por pesquisa, orçamento por execução e novidade coletada.

Dependência: Fila + Scheduler. Evidência local: `apps/worker/src/jobs/radar.ts`. [Referência externa](https://docs.nexlev.io/docs/mcp/daily-analytics).

## 5. Diagnóstico do design

Nas demonstrações oficiais, o painel de canais usa superfície clara, lateral fixa, navegação agrupada, cartões/listas expansíveis, chips de classificação e métricas próximas dos melhores vídeos. A extensão demonstra alternância entre busca rápida/profunda, ordenação e expansão de detalhes. A utilidade vem da continuidade entre evidência, métricas e ação, não de uma paleta específica. [Produto](https://www.nexlev.io/niche-finder), [extensão](https://www.nexlev.io/chrome-extension).

Nas páginas públicas navegadas foram observadas Inter e Plus Jakarta Sans; na tela pública de login, Inter. Isso não comprova as fontes de todas as telas privadas. Também não houve medição autenticada de espaçamentos, breakpoints ou estados de erro. Não recomendar reprodução pixel a pixel com essas lacunas.

**Adaptação proposta, mantendo o Garimpo claro:**

1. Início mostra “Quero criar um canal” e “Acompanhar meus canais”, com uma ação principal por contexto.
2. Descobrir começa por oportunidades; pesquisa avançada fica como refinamento. Idioma em inglês pode ser preferência, sem restringir os demais idiomas.
3. Cartão de oportunidade mostra até três evidências, motivos e “Estudar este nicho”. Métricas completas ficam no detalhe.
4. Canal tem cabeçalho resumido e abas coerentes para vídeos, evolução, estratégia e referências; todos os gráficos mostram período e origem.
5. Biblioteca unifica favoritos, pastas de acompanhamento, notas e projetos; salvar não fica espalhado em modelos diferentes.
6. Detalhe liga a referência a um briefing original, título, capa e projeto. Não confundir copiar uma referência com produzir um vídeo final.
7. Estados vazios explicam falta de cobertura, filtro restritivo, dado incerto ou erro de provedor. Um filtro sem dado não pode parecer defeituoso.
8. Atualização, confiabilidade e custo ficam disponíveis sem poluir o cartão. Preservar teclado, foco, carregamento, mobile e links que mantenham a pesquisa.

A navegação pessoal pode ficar em cinco áreas: **Oportunidades, Pesquisa, Acompanhamento, Biblioteca e Produção**. Configurações reúne provedores, contas, orçamento, tarefas e MCP. Cursos, cobrança, vendas e time ficam fora do caminho principal.

## 6. Arquitetura necessária

**Manter:** React/Vite, componentes existentes, Vercel para interface/API leve, Postgres/Supabase e autenticação atual enquanto a experiência pessoal é aprimorada. Não é necessário reescrever o aplicativo inteiro.

**Adicionar uma camada de dados:** adaptadores para YouTube público, eventual fornecedor Nexlev/API, Analytics dos seus canais via OAuth e classificadores. Cada evidência deve registrar `source`, `observed_at`, `collected_at`, `method`, `confidence`, versão do modelo e identificador externo. Dados de fornecedores diferentes não devem ser mesclados silenciosamente como se fossem medições equivalentes.

**Novos módulos propostos:** fila persistente de tarefas, classificações por amostra, taxonomia de nichos, embeddings, oportunidades e evidências, pesquisas acompanhadas, avaliações manuais, gerações de thumbnails e eventos do projeto. Os nomes de tabelas sugeridos são novos: `research_jobs`, `channel_assessments`, `niche_clusters`, `content_embeddings`, `opportunity_candidates`, `opportunity_evidence`, `watch_searches`, `provider_observations`, `thumbnail_versions`, `youtube_connections`.

**Processamento:** tarefas assíncronas com estados, tentativas, timeout, idempotência, limite de custo e cancelamento. Classificação multimodal, áudio, frames, render e buscas extensas precisam de um worker durável. O frontend deve continuar exibindo andamento se a aba fechar e reabrir. Persistir mídia em storage de objetos, não no disco efêmero de uma função serverless.

**Renderização hoje:** `/api/studio` em produção retornou HTTP 200, mas `enabled=false`, informando dependência do painel local. Portanto, publicar o site não tornou o Estúdio independente do PC. Para isso, implementar worker hospedado, storage, fila e callback de conclusão. Nenhuma alteração dessa infraestrutura foi executada nesta análise.

**Semelhança:** avaliar Postgres com suporte vetorial e modelo escolhido por teste de recuperação. Não impor um modelo ou dimensão antes de testar português/inglês e tipos visuais. Busca textual continua como fallback; atualização do modelo deve versionar/reindexar os vetores.

## 7. Ponto crítico: cota do YouTube

O código usa `QUOTA_COST.search = 100`, um contador diário único e limite configurado de 10.000. A documentação oficial consultada hoje descreve **100 chamadas diárias de search.list em bucket próprio, com custo 1 por chamada**, além de 10.000 unidades compartilhadas pelos outros endpoints; páginas adicionais consomem chamadas adicionais. Isso exige revisão do controle e dos textos do produto. [Tabela atual do Google](https://developers.google.com/youtube/data/determine_quota_cost), [search.list](https://developers.google.com/youtube/data/reference/rest/v3/search/list).

Não basta mudar “100” para “1”: é necessário confirmar os limites efetivos do projeto no Cloud Console, separar buckets, migrar o ledger e testar concorrência. `spend()` hoje lê disponibilidade e depois incrementa; execuções concorrentes podem reservar além do planejado. Precisamos de reserva atômica e chave idempotente por requisição. Manter contabilização por fornecedor e custo de inferência separado da cota pública.

## 8. Plano de execução e aceite

### Fase A — Cobertura e confiabilidade (P0)

Auditar buckets reais do projeto; corrigir reserva de cota; classificar lote inicial de canais já existentes com orçamento; revisar manualmente uma amostra; distinguir evidência por texto/capa de evidência por vídeo; medir quantos registros têm áudio conhecido. Não iniciar novas coletas caras antes de aproveitar os 172 canais existentes.

**Aceite:** contadores conciliáveis com requisições, teste concorrente sem ultrapassar orçamento, rótulos de fonte/confiança, fila recuperável e painel de cobertura por idioma/nicho. Nenhuma hipótese vira faceless confirmado sem evidência suficiente.

### Fase B — Recomendações de verdade (P1)

Agrupar títulos/descrições e canais, separar tema de formato, identificar subnichos, diversificar candidatos e vincular vídeos de múltiplos canais. Gerar briefing de oportunidade com LLM apenas a partir das evidências recuperadas. Usuário pode aceitar, descartar e explicar preferência.

**Aceite:** pedido “canal novo, inglês, faceless, sem nicho definido” retorna oportunidades com evidências, justificativa, contraexemplos e data. Uma oportunidade forte exige exemplos de mais de um canal; se a base não sustentar isso, mostrar ideia não validada e próximo passo. Definir cobertura mínima no piloto, sem inventar dados para preencher cartões.

### Fase C — Pesquisa e acompanhamento (P1)

Busca semântica com filtros revisáveis; comparação de canais; pesquisas acompanhadas independentes; fila de coleta diária com limite por busca e aviso de novidade; histórico de avaliação. Alertas dentro do app primeiro. Novidade coletada e vídeo recém-publicado são eventos distintos.

**Aceite:** critérios completos persistem e são reaplicados pela tarefa agendada, resultados não duplicam, é possível identificar a origem e o custo de cada referência, e falhas parciais preservam o restante da execução.

### Fase D — Biblioteca e estudo (P1/P2)

Unificar coleções e pastas; adicionar notas/tags/trechos; análise de roteiro e transcrição; conectar produção ao briefing. Evoluir semelhantes de texto e implementar índice visual, sem rotular busca temática como visual.

**Aceite:** qualquer evidência vira item pesquisável e pode ser usada no projeto, com direitos/procedência registrados quando houver mídia. A busca visual é avaliada com exemplos positivos e negativos rotulados; não usar apenas um número de similaridade sem contexto.

### Fase E — Integrações e criação em nuvem (P2)

Trabalhador durável, storage e render; histórico e edição de thumbnails; MCP útil com escopos; API versionada/n8n; OAuth para seus canais. Integração opcional com fonte externa para campos proprietários. Não ligar provedor pago ou conta sem decisão específica.

**Aceite:** um projeto de teste conclui depois de fechar a aba e desligar o computador, o arquivo fica no storage, geração tem limite de gasto e status persistente, tokens não chegam ao frontend e contas podem ser desconectadas.

### Fase F — Especializados (P3)

Patrocínios, afiliados, CMS, análise multiplataforma e recursos de postagem do próprio canal, se passarem a ser úteis. Para o seu objetivo imediato, são posteriores a descoberta, evidência e produção.

Esforço relativo no inventário: **P** = alteração concentrada; **M** = módulo com API/dados/interface; **G** = pipeline ou integração com dependências. Não são prazos ou orçamentos. Uma estimativa de prazo depende do piloto, do provedor e dos critérios de qualidade escolhidos.

## 9. Construir, integrar ou manter indisponível

**Construir no Garimpo:** experiência pessoal, ingestão controlada, biblioteca, notas, agrupamentos, ranking explicável, comparação, filas, regras próprias, briefing e ponte ao Estúdio.

**Avaliar integração oficial:** Nexlev MCP/API para catálogo e campos que já fornecem; benefícios dependem do plano, limites e licença. Pode acelerar cobertura, mas introduz dependência de terceiros. Não é necessário contratar nada para começar o P0 com a base atual. Uma integração de pesquisa não substitui automaticamente um worker de renderização.

**Exige autorização dos seus canais:** receita real, retenção, fontes de tráfego, demografia e relatórios consolidados. São recursos diferentes dos dados públicos de concorrentes.

**Manter como estimativa/indisponível até existir fonte:** RPM e receita de terceiros, monetização confirmada, volume de buscas, audiência geográfica de qualquer canal e previsão de saturação. A condição de uso pessoal não entrega os modelos internos, a base histórica ou a precisão do Nexlev.

## 10. Lacunas que exigem acesso à conta Nexlev

Ainda falta conferir a navegação autenticada atual, todos os filtros com seus valores, estados de resultados/erros, permissões do plano, consistência de contagens, comportamento do tracker, telas de geração e edição, histórico, limites efetivos, responsividade e fluxo completo de exportação/coleções. Esse checklist está pendente por falha da ferramenta de controle, não por uma conclusão de que esses recursos não existem.

O relatório é uma auditoria documental e técnica ampla, com observações visuais públicas. Não é uma alegação de ter entendido o backend ou testado todas as funções do produto. A próxima etapa recomendada de implementação é a **Fase A**, seguida da **Fase B**.

## Evidências locais

- `baseline.json`: números observados no Garimpo e limites da cobertura.
- `feature-gap.json`: inventário estruturado das 42 capacidades.
- `source-index.json`: 56 páginas oficiais indexadas com URL canônica.
- `dashboard-public-ui.json`, `niche-finder-ui.json`, `extension-ui.json`: navegação pública e estilos observados.
- `ui-official-*.png`: capturas de imagens de demonstração hospedadas pelo Nexlev.
- `ui-*-guide-2025.png`: evidência histórica, identificada como tal.

As cópias locais da documentação são material de consulta para esta auditoria e não foram inseridas no Garimpo nem publicadas na Vercel. Não houve mudanças no produto durante o diagnóstico.
