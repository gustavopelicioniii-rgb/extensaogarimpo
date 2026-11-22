# Pesquisa do Garimpo

Abra **Pesquisa** na lateral. A consulta e os filtros ficam na URL, incluindo os links antigos de Descobrir.

- **Para você:** referências do radar e termos encontrados nos títulos da base. Edite os interesses para orientar as próximas varreduras.
- **Palavras-chave:** termos relacionados, correspondentes, perguntas e salvos; filtros por período, tópico e idioma. Marque linhas para exportar somente a seleção, ou exporte a lista atual. Os termos salvos persistem no banco.
- **Vídeos:** referências longas, com filtro de publicação, visualizações, inscritos, país, idioma, outlier e canais classificados sem rosto.
- **Shorts:** o mesmo fluxo, em cartões verticais. O formato é estimado pela duração; não confirma orientação do vídeo.
- **Canais:** cartões compactos; filtre idade, inscritos, país, idioma, atividade recente e quantidade de vídeos. A opção 2× destaca canais com vídeos acima da mediana.
- **Miniaturas:** galeria das referências. Clique para abrir detalhes e ampliar a imagem original.

**Minha base** consulta o banco sem gastar cota YouTube e pagina 48 resultados por vez. **Buscar no YouTube** só faz a consulta ao clicar em Pesquisar. Os filtros numéricos e a classificação se aplicam ao lote coletado; Carregar mais amplia a amostra. Inscritos ocultos, país não informado, idioma não identificado e métricas ausentes não são tratados como valores conhecidos. Na descoberta externa de canais, a região orienta os resultados do YouTube, sem confirmar o país do canal; outlier e classificação sem rosto ficam disponíveis após análise na base.

Clique na miniatura/título para ver a prévia, salvar o vídeo/canal, abrir o YouTube, modelar título ou capa, buscar títulos/miniaturas do tema, analisar o canal e criar um projeto no Estúdio. O menu de três pontos também oferece ações e salvamento. Títulos e miniaturas semelhantes são encontrados por termos do tema; não é uma comparação visual por IA. A geração de capas continua dependendo da configuração de IA existente.

As palavras-chave representam a presença nos títulos coletados. Views e ritmo agregam as referências, com sobreposição entre linhas. Não representam volume de pesquisas, concorrência SEO ou uma pontuação geral do mercado. A amostra é limitada aos 2.500 vídeos mais recentes do recorte, e a comparação percentual é omitida quando esse limite é atingido. Termos salvos fora da amostra exibem dados indisponíveis.

Outlier compara o vídeo à mediana do canal. Views/h distingue medições entre coletas da média desde a publicação. A classificação sem rosto depende da análise já existente. Nenhuma dessas métricas confirma receita ou monetização.

Histórico e consultas salvas continuam no link ao final da página. As alterações desta story foram disponibilizadas no servidor local; publicação na Vercel é uma etapa separada.

## Atalhos, ranking e referências selecionadas (Story 1.37)

Os quatro atalhos aplicam conjuntos completos de filtros, com idioma livre nos presets que não especificam idioma. Em **Minhas buscas**, salve os critérios atuais e reabra depois; são até 30 buscas persistidas no banco. **Novos publicados** usa a data da última marcação de vistos. A filtragem usa os dados da base alimentada pelas coletas; abrir uma busca salva não executa YouTube automaticamente.

**Melhores oportunidades** usa uma heurística de ritmo, idade, outlier limitado a 20×, tamanho da amostra e frescor. O outlier só recebe peso com pelo menos cinco vídeos do mesmo formato e mediana de pelo menos mil views; coletas acima de 72h e ritmo apenas histórico reduzem prioridade. Os valores originais de outlier continuam visíveis. **Por quê?** explica a decisão e os dados ausentes. Isso não representa previsão de viralização ou receita.

Selecione até 50 vídeos pelos checkboxes. Salve vídeos ou canais por coleção, com deduplicação de canais; deixar a coleção vazia preserva uma coleção já existente. Compare de dois a três vídeos lado a lado. Da comparação e dos detalhes, continue para títulos, capas ou criação do projeto no Estúdio.

Em Minhas buscas, **Usar este tema no radar diário** aplica ao radar único o tema, idioma, formato e máximo de inscritos. Os demais filtros continuam na busca salva. Essa ação substitui as preferências do radar, preserva a ativação/limite de canais e não inicia execução. O próprio painel informa quando o agendamento está desligado. Para ajustar ativação e horário, abra Configurações → Varredura diária.

Publicado em produção na Vercel em 18/11/2026: https://garimpo-youtube-hazel.vercel.app/#/descoberta?aba=videos.
