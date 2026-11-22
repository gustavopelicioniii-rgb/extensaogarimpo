# Contrato de cobertura e revisão — backend

Rota da nova UI: `/cobertura`. O integrador registra `registerCoverageRoutes(app, db, clock)` após a autenticação existente. Este módulo não altera `app.ts` nem fornece autenticação própria. Nenhum endpoint chama YouTube, LLM ou mídia remota. Não há deploy nesta entrega.

## GET /api/coverage

Parâmetros opcionais: `since`/`until` (ISO com timezone, filtram **data de descoberta** `channels.added_at`), `staleDays` (1–3650, padrão 30), `reviewOnly=true|false` (padrão false), `limit` (1–100, padrão 20), `offset` (padrão 0). População: canais ativos. Contadores referem-se à população inteira filtrada; `limit` limita apenas cards. Vídeos futuros não entram.

Campos estáveis:

```ts
{
  generatedAt: string,
  filters: {since: string|null, until: string|null, staleDays: number, reviewOnly: boolean},
  totals: {
    channels: number, videos: number, channelsWithAssessments: number,
    channelsNeedingReview: number, channelsWithKnownAudioMetadata: number,
    videosWithAudioMetadata: number, channelsWithVideoEvidence: number, audioAnalyzed: number
  },
  byLanguage: Array<{language: string, channels: number, videos: number, source: string}>,
  byFaceless: {
    verifiedFaceless: number, verifiedWithPresenter: number,
    inferredFaceless: number, inferredWithPresenter: number, unknown: number
  },
  byNiche: Array<{niche: string|null, channels: number, inferred: number, verified: number, legacy: number}>,
  dates: {
    oldestDiscoveredAt: string|null, newestDiscoveredAt: string|null,
    oldestCollectedAt: string|null, newestCollectedAt: string|null,
    oldestAssessmentAt: string|null, newestAssessmentAt: string|null, staleBefore: string
  },
  gaps: Array<{code: string, channels: number, channelIds: string[]}>,
  channels: Array<{
    channelId: string, title: string,
    faceless: AssessmentSummary,
    audioLanguage: {
      value: string|null, status: 'unknown'|'inferred', source: string,
      method: 'audio_metadata', confidence: number|null,
      sampleSize: number, knownSamples: number, counts: Record<string,number>,
      videoIds: string[], audioVerified: false
    },
    niche: AssessmentSummary,
    lastRefreshedAt: string|null, lastAssessedAt: string|null,
    needsReview: boolean, gaps: string[]
  }>,
  pagination: {offset: number, limit: number, total: number, nextOffset: number|null}
}
type AssessmentSummary = {
  assessmentId: number|null, value: boolean|string|null,
  status: 'unknown'|'inferred'|'verified', method: string|null,
  confidence: number|null, source: string|null, model: string|null, assessedAt: string|null
}
```

`channels` contém **registros reais do banco**, com título e identificador para seleção de revisão. Não são exemplos gerados nem uma lista editorial fixa. Campos ausentes são `null`/`unknown`, nunca `false` por falta de classificação. Para preencher a fila, consultar `/api/coverage?reviewOnly=true&limit=20` e usar `channelId` para carregar o histórico. `gaps.channelIds` é amostra de até 20 IDs por lacuna; o contador é completo.

`byLanguage.language = "unknown"` representa falta de consenso no canal ou falta de metadado no vídeo. Contagens de canais e vídeos têm denominadores diferentes. Canal: até 10 uploads recentes, ao menos dois com metadado, cobertura de pelo menos metade da amostra e um único idioma normalizado. Vídeo: seu próprio metadado. Fonte de áudio explícita: `youtube.videos.snippet.defaultAudioLanguage`. Título, país, `channels.default_language` e `ai_language` não participam. `audioVerified: false` deve aparecer como **“Idioma por metadados · áudio não analisado”**. `confidence` mede cobertura do metadado na amostra, não precisão de reconhecimento de fala. Estes cards leem os metadados locais atuais; a existência de avaliação persistida é contabilizada separadamente.

Códigos de lacuna: `missing_faceless_assessment`, `faceless_unknown`, `faceless_inferred`, `legacy_faceless`, `missing_video_evidence`, `missing_audio_metadata`, `audio_language_inconclusive`, `missing_language_assessment`, `missing_niche_assessment`, `legacy_niche`, `low_confidence`, `stale_assessment`, `stale_collection`. Lacunas podem sobrepor-se; não somar seus contadores como se fossem canais únicos. `low_confidence`: valor não nulo com confiança conhecida menor que 0,7. Legado continua rotulado e nunca entra como faceless verificado.

## GET /api/assessments?channelId=UC...

`channelId` obrigatório; `limit` (1–100, padrão 50), `beforeId` opcional. Retorna `{channelId, current: {faceless, language, niche}, items: Assessment[], nextBeforeId: number|null}`. `current` traz objeto completo ou `null`; não é afetado pela paginação do histórico.

```ts
type Assessment = {
  id: number, channelId: string, facet: 'faceless'|'language'|'niche',
  value: boolean|string|null, status: 'unknown'|'inferred'|'verified'|'released',
  source: string, method: string, methodVersion: string, model: string|null,
  assessedAt: string, recordedAt: string, confidence: number|null,
  reason: string, evidence: Evidence[], reviewedBy: string|null
}
type Evidence = {
  kind: 'title'|'thumbnail'|'avatar'|'channel_metadata'|'video'|'video_metadata'|'manual_note'|'legacy',
  source: string, videoId?: string, url?: string, field?: string,
  value?: string|boolean|null, at?: string, startSec?: number, endSec?: number
}
```

Métodos: `titles_only`, `thumbnails`, `video_sample`, `audio_metadata`, `manual_review`, `manual_release`, `legacy_import`. `thumbnails` é inferência, não análise de vídeo. `titles_only` deixa faceless desconhecido. `video_sample` exige referência ao vídeo e posição na amostra. O histórico é inserido sem reescrever registros anteriores. O ID de gravação define a ordem, mesmo se a data declarada de uma análise automática for antiga. Uma revisão permanece efetiva até liberação explícita, inclusive quando há nova análise automática. `reviewedBy` é o responsável declarado, não uma identidade autenticada pelo módulo.

Compatibilidade: `channels.is_faceless`, `faceless_source`, `faceless_confidence` continuam como projeção para a pesquisa/oportunidades existentes. `faceless_source='ai'` representa hipótese e `faceless_source='manual'` sozinho também não prova revisão por vídeo. Para confirmação e procedência, usar `currentChannelAssessments` ou o novo endpoint; **não deduzir `verified` a partir de confiança alta**. A migration apenas adiciona o diário e importa snapshots legados, sem atualizar nenhum canal. Correções manuais históricas permanecem prioritárias, mas com método `legacy_import` e estado `inferred` até revisão com evidência. Fontes de áudio correntes nos cards são independentes de idiomas legados não verificados.

## POST /api/assessments/manual

Corpo estrito (campos extras são rejeitados):

```json
{
  "channelId": "UCaaaaaaaaaaaaaaaaaaaaaa",
  "facet": "faceless",
  "action": "set",
  "value": true,
  "reason": "Revisei a amostra e não há apresentador recorrente.",
  "reviewedBy": "usuario-local",
  "confidence": 0.9,
  "evidence": [{"kind":"video","source":"manual.video_review","videoId":"abcdefghijk","startSec":0,"endSec":90}]
}
```

IDs do exemplo são ilustrativos: a chamada exige canal e vídeos **existentes e pertencentes ao canal** no banco. O backend não baixa nem assiste ao vídeo. `verified` com método `manual_review` registra uma avaliação humana da amostra, não prova de todo o catálogo. Revisão de rosto sem referência a vídeo fica `inferred`. `value:null` com `action:set` fixa indeterminação até liberação. Nicho recebe string ou null. Idioma recebe código normalizado (ex.: `en`, `pt`, `de`) ou null; valor conhecido exige evidência `video_metadata` com fonte acima, `field:default_audio_language`, e metadado correspondente salvo no vídeo. Continua `inferred`, sem reconhecimento de áudio.

Liberação: mesmo corpo com `action:"release"`, `value:null`, motivo e responsável. Não apaga o histórico: volta à última hipótese não manual disponível. Retorno **201** `{item: Assessment, current: Assessment|null}`. Consultas inválidas/JSON inválido/valores sem evidência: **400** `{error, issues?}`; canal inexistente: **404** `{error}`. Erros de banco seguem o tratamento geral do servidor.
