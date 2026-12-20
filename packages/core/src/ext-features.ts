/**
 * Recursos da extensão, na mesma lista que o painel mostra em Extensão do Chrome → Visão geral.
 * O painel e o menu da extensão gravam os mesmos interruptores (servidor + chrome.storage).
 *
 * status:
 *  - "youtube": roda dentro do YouTube pela extensão;
 *  - "painel": abre uma tela do painel (não precisa da extensão);
 *  - "em-breve": ainda não existe no Garimpo; o motivo fica em `reason`.
 */
export const EXT_FEATURES = [
  { id: "monetization", title: "Monetização e ganhos estimados", description: "No canal, confere anúncios nos vídeos recentes (sem login) e mostra se a monetização é provável, com a faixa de ganhos do mês pelo RPM das Configurações. É estimativa, não dado oficial.", status: "youtube" },
  { id: "monetizationQueue", title: "Conferir monetização da base em segundo plano", description: "Com uma aba do YouTube aberta e visível, confere um canal da sua base a cada 30 segundos (sem login e sem gastar cota). Cada canal é reconferido depois de 7 dias.", status: "youtube" },
  { id: "adBreaks", title: "Planejador de anúncios intermediários", description: "Sugira pausas usando os tempos dos capítulos e revise antes de aplicar no YouTube Studio.", status: "painel", path: "/extensao/recursos?f=anuncios" },
  { id: "thumbCompressor", title: "Compressor de miniaturas", description: "Comprima uma imagem no navegador e baixe uma versão de até 2 MB.", status: "painel", path: "/extensao/recursos?f=compressor" },
  { id: "thumbTester", title: "Testador de Miniaturas e Títulos", description: "Teste suas miniaturas e títulos numa página inicial do YouTube simulada.", status: "painel", path: "/extensao/testador" },
  { id: "subsCount", title: "Contagem de assinantes", description: "Veja quantos inscritos um canal tem nos selos das capas.", status: "youtube" },
  { id: "similarVideos", title: "Vídeos semelhantes", description: "Descubra facilmente vídeos semelhantes ao que você está assistindo.", status: "youtube" },
  { id: "similarChannels", title: "Canais semelhantes", description: "Busque em tempo real canais com mais de 80% de similaridade, dentro da própria página do YouTube.", status: "youtube" },
  { id: "channelAnalytics", title: "Análise de Canal", description: "Veja análises detalhadas de qualquer canal.", status: "youtube" },
  { id: "copyTitle", title: "Copiar título", description: "Copie o título de qualquer vídeo.", status: "youtube" },
  { id: "hideShorts", title: "Ocultar Shorts", description: "Oculte os Shorts da página inicial, das inscrições e da busca para se concentrar em pesquisas mais aprofundadas.", status: "youtube" },
  { id: "commentFilter", title: "Filtro de comentários", description: "Busque palavras ou perguntas nos comentários carregados e copie trechos.", status: "youtube", action: "/extensao/recursos?f=comentarios" },
  { id: "searchTerms", title: "Análise de termos de pesquisa", description: "Veja um resumo de qualquer termo de pesquisa: outliers, ritmo e canais da base.", status: "youtube" },
  { id: "sortPopular", title: "Vídeos ordenados por popularidade", description: "Ordene os vídeos carregados de qualquer página por views, ritmo ou outlier.", status: "youtube" },
  { id: "nicheOverview", title: "Visão geral do nicho", description: "Encontre o nicho ideal com os canais e números da sua base.", status: "painel", path: "/nicho" },
  { id: "videoAnalytics", title: "Análise de visualizações de vídeo", description: "Veja views, ritmo por hora e histórico de qualquer vídeo da base.", status: "youtube" },
  { id: "aiThumbs", title: "Gerador de miniaturas de IA", description: "Gere miniaturas com IA a partir da referência que você escolher.", status: "painel", path: "/thumbs" },
  { id: "sponsorship", title: "Divulgações de patrocínio", description: "Localize declarações sobre patrocínio ou afiliados na descrição pública do vídeo.", status: "youtube", action: "/extensao/recursos?f=patrocinio" },
  { id: "communityActions", title: "Triagem de comentários", description: "Selecione e copie comentários em grupo e abra os originais para revisão no YouTube.", status: "youtube", action: "/extensao/recursos?f=comentarios" },
  { id: "moreVideoAnalytics", title: "Mais análises de vídeo", description: "Analise vídeos ao longo do tempo com períodos personalizados.", status: "painel", path: "/analise" },
  { id: "studioInsights", title: "Insights do YouTube Studio", description: "Importe um CSV do seu canal para ver visualizações por dia e vídeos mais vistos.", status: "painel", path: "/extensao/recursos?f=analises" },
  { id: "channelAnalyzer", title: "Analisador de Canal", description: "Analise qualquer canal e obtenha um relatório detalhado no painel.", status: "youtube" },
  { id: "profitCalculator", title: "Calculadora de lucro líquido", description: "Calcule lucro e margem com seus valores de receita, custos e tributos.", status: "painel", path: "/extensao/recursos?f=lucro" },
  { id: "searchFilters", title: "Filtros de pesquisa avançada", description: "Aplique filtros à página de pesquisa para encontrar o conteúdo desejado.", status: "youtube" },
  { id: "subsFilters", title: "Filtro de Assinaturas Avançadas", description: "Aplique filtros ao feed de inscrições para encontrar o conteúdo desejado.", status: "youtube" },
  { id: "homeFilters", title: "Filtro Avançado da Página Inicial", description: "Aplique filtros à página inicial para encontrar o conteúdo desejado.", status: "youtube" },
  { id: "channelFilters", title: "Filtro avançado da página do canal", description: "Aplique filtros à página do canal para encontrar o conteúdo desejado.", status: "youtube" },
  { id: "transcript", title: "Análise de transcrição", description: "Abra e copie a transcrição de qualquer vídeo.", status: "youtube" },
  { id: "combinedAnalytics", title: "Análise Combinada", description: "Combine as análises de vários canais em um único painel.", status: "painel", path: "/comparar-canais" },
  { id: "outlierScore", title: "Pontuação de valor atípico de vídeo", description: "Veja o desempenho de um vídeo em comparação com o normal do canal, nas capas.", status: "youtube" },
  { id: "viewsPerHour", title: "Visualizações de vídeo por hora", description: "Veja quantas visualizações um vídeo está recebendo por hora.", status: "youtube" },
  { id: "videoCardShot", title: "Captura do cartão de vídeo", description: "Baixe um PNG com o título e as métricas do vídeo aberto.", status: "youtube", action: "/extensao/recursos?f=video" },
  { id: "analyticsShot", title: "Captura de análises sem identificação", description: "Exporte o gráfico de views do CSV sem nome do canal, títulos ou dados de receita.", status: "painel", path: "/extensao/recursos?f=analises" },
  { id: "performanceShot", title: "Captura de desempenho do vídeo", description: "Exporte as métricas do vídeo aberto sem título, nome do canal ou URL.", status: "youtube", action: "/extensao/recursos?f=video" },
  { id: "timelineTools", title: "Ferramentas da linha do tempo", description: "Avance, volte, pule para um tempo ou copie o link na posição atual.", status: "youtube", action: "/extensao/recursos?f=video" },
  { id: "saveThumbnail", title: "Salvar miniatura", description: "Baixe a miniatura em alta resolução de qualquer vídeo sem precisar reproduzi-lo.", status: "youtube" },
  { id: "shortsAnalytics", title: "Análise de Shorts", description: "Veja análises do Short aberto: views, ritmo e normal do canal.", status: "youtube" },
  { id: "commentAnalyzer", title: "Analisador de comentários", description: "Encontre termos recorrentes, perguntas e sinais de sentimento nos comentários carregados.", status: "youtube", action: "/extensao/recursos?f=comentarios" },
  { id: "uploadSkip", title: "Revisão de upload", description: "Confira capa, público, direitos, monetização e visibilidade antes de publicar pelo Studio.", status: "painel", path: "/extensao/recursos?f=upload" },
  { id: "highlightChannels", title: "Vídeos de canais em destaque", description: "Sinalize nas capas vídeos de canais guardados na Biblioteca ou em pastas.", status: "youtube", action: "/extensao/recursos?f=video" },
  { id: "swipeFile", title: "Arquivo de referência", description: "Salve vídeos, miniaturas, Shorts e canais na Biblioteca para consultar depois.", status: "youtube" },
  { id: "quickChannel", title: "Análise rápida de canal", description: "Números principais, canais semelhantes e crescimento logo abaixo do cabeçalho do canal.", status: "youtube" },
  { id: "passiveCapture", title: "Atualizar views ao assistir", description: "Usa a página aberta para atualizar canais da base, sem gastar cota da API.", status: "youtube" },
  { id: "autoMeasure", title: "Medir canais que eu abrir", description: "Coleta as métricas de todo canal fora da base que você abrir. Gasta cota da API.", status: "youtube", defaultOff: true },
] as const satisfies readonly {
  id: string;
  title: string;
  description: string;
  status: "youtube" | "painel" | "em-breve";
  reason?: string;
  path?: string;
  action?: string;
  defaultOff?: boolean;
}[];

/** "Em breve": ainda não existe (a lista pode ficar sem nenhum). */
export const isSoonFeature = (f: { status: string }): boolean => f.status === "em-breve";

export type ExtFeatureId = (typeof EXT_FEATURES)[number]["id"];
export type ExtFeatureFlags = Record<ExtFeatureId, boolean>;
export const EXT_FEATURE_IDS = EXT_FEATURES.map((f) => f.id) as ExtFeatureId[];

/**
 * Como o menu da extensão mostra os recursos do YouTube: em grupos, com um interruptor só para
 * os que controlam a mesma peça na tela. O painel continua com a lista completa, um a um.
 */
export interface ExtMenuItem {
  title: string;
  description: string;
  ids: readonly ExtFeatureId[];
}
export const EXT_MENU: readonly { id: string; title: string; items: readonly ExtMenuItem[] }[] = [
  { id: "capas", title: "Capas e listas", items: [
    { title: "Selos nas capas", description: "Outlier e views por hora; inscritos ao passar o mouse.", ids: ["outlierScore", "viewsPerHour", "subsCount"] },
    { title: "Filtros dos vídeos", description: "Botão Filtros na busca, no início, nas inscrições e nos canais.", ids: ["searchFilters", "subsFilters", "homeFilters", "channelFilters", "sortPopular"] },
    { title: "Resumo da busca", description: "Faixa com média, mediana e outliers do termo pesquisado.", ids: ["searchTerms"] },
    { title: "Marcar canais salvos", description: "Avisa na capa quando o canal já está nos seus Salvos.", ids: ["highlightChannels"] },
    { title: "Ocultar Shorts", description: "Some com os Shorts do início, das inscrições e da busca.", ids: ["hideShorts"] },
  ] },
  { id: "video", title: "Página do vídeo", items: [
    { title: "Números do vídeo e do Short", description: "Outlier, ritmo e comparação com o normal do canal.", ids: ["videoAnalytics", "shortsAnalytics"] },
    { title: "Salvar referência", description: "Guarda vídeos, Shorts e canais nos seus Salvos.", ids: ["swipeFile"] },
    { title: "Transcrição", description: "Lê e copia a legenda ligada no player.", ids: ["transcript"] },
    { title: "Vídeos parecidos", description: "Busca no Garimpo vídeos com o mesmo tema.", ids: ["similarVideos"] },
    { title: "Comentários", description: "Filtra, analisa e copia os comentários carregados.", ids: ["commentFilter", "commentAnalyzer", "communityActions"] },
    { title: "Copiar título e miniatura", description: "Atalhos dentro de Mais.", ids: ["copyTitle", "saveThumbnail"] },
    { title: "Imagem com os números", description: "Baixa um PNG com ou sem o nome do vídeo.", ids: ["videoCardShot", "performanceShot"] },
    { title: "Linha do tempo", description: "Pula para um tempo e copia o link naquele ponto.", ids: ["timelineTools"] },
    { title: "Divulgações de patrocínio", description: "Procura declarações na descrição do vídeo.", ids: ["sponsorship"] },
  ] },
  { id: "canal", title: "Página do canal", items: [
    { title: "Análise rápida do canal", description: "Views ganhas, inscritos, normal por vídeo e outliers.", ids: ["quickChannel", "channelAnalytics", "channelAnalyzer"] },
    { title: "Canais semelhantes", description: "Busca na hora canais com mais de 80% de semelhança.", ids: ["similarChannels"] },
    { title: "Monetização e ganhos", description: "Confere anúncios e estima ganhos, no canal e no vídeo.", ids: ["monetization"] },
  ] },
  { id: "coleta", title: "Coleta automática", items: [
    { title: "Atualizar views ao assistir", description: "Atualiza canais da base pela página aberta. Não gasta cota.", ids: ["passiveCapture"] },
    { title: "Conferir monetização da base", description: "Um canal a cada 30 s, com o YouTube aberto. Não gasta cota.", ids: ["monetizationQueue"] },
    { title: "Medir canais que eu abrir", description: "Põe na base todo canal novo que você abrir. Gasta cota.", ids: ["autoMeasure"] },
  ] },
];

/** Tudo ligado, menos o que gasta cota sem você pedir e o que ainda não existe. */
export function defaultExtFeatures(): ExtFeatureFlags {
  return Object.fromEntries(EXT_FEATURES.map((f) => [f.id, !isSoonFeature(f) && !("defaultOff" in f && f.defaultOff)])) as ExtFeatureFlags;
}

/** Aceita qualquer objeto: chaves desconhecidas saem, ausentes ficam no padrão, "em breve" fica desligado. */
export function normalizeExtFeatures(raw: unknown): ExtFeatureFlags {
  const base = defaultExtFeatures();
  if (!raw || typeof raw !== "object") return base;
  for (const f of EXT_FEATURES) {
    const v = (raw as Record<string, unknown>)[f.id];
    if (typeof v === "boolean" && !isSoonFeature(f)) base[f.id] = v;
  }
  return base;
}

/**
 * Interruptores → os blocos que a extensão desenha. Um bloco aparece se algum recurso dele estiver ligado.
 */
export function extBlocks(flags: ExtFeatureFlags) {
  return {
    badges: flags.outlierScore || flags.viewsPerHour || flags.subsCount,
    watchPanel: flags.videoAnalytics || flags.transcript || flags.similarVideos || flags.swipeFile || flags.copyTitle || flags.saveThumbnail || flags.shortsAnalytics
      || flags.commentFilter || flags.commentAnalyzer || flags.communityActions || flags.timelineTools || flags.videoCardShot || flags.performanceShot || flags.sponsorship,
    channelPanel: flags.channelAnalytics || flags.similarChannels || flags.quickChannel || flags.channelAnalyzer,
    searchSummary: flags.searchTerms,
    filters: flags.searchFilters || flags.subsFilters || flags.homeFilters || flags.channelFilters || flags.sortPopular,
    hideShorts: flags.hideShorts,
    passiveCapture: flags.passiveCapture,
    autoMeasure: flags.autoMeasure,
  };
}
