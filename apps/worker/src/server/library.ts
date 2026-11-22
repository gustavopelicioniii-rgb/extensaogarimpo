import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Db } from "../db/client";
import { toCsv } from "./csv";

/**
 * Fase D: biblioteca somente a partir de favoritos e canais de pastas existentes.
 * Nenhuma rota deste módulo salva favoritos, move coleções ou consulta provedores.
 * PUT é uma edição parcial de estudo; null limpa campos opcionais e [] limpa listas.
 * Coleção é exclusivamente discovery_bookmarks.data.collection; pasta não é coleção.
 */
const Kind = z.enum(["video", "channel"]);
type Kind = z.infer<typeof Kind>;
const MAX_SAMPLE = 10_000;
// JSONB/Postgres não aceita NUL ou surrogates isolados; rejeita antes de gravar.
const postgresText = (value: string) => !value.includes(String.fromCharCode(0)) && !/[\uD800-\uDFFF]/u.test(value);
const Identifier = z.object({ kind: Kind, id: z.string() }).refine(({ kind, id }) =>
  (kind === "video" ? /^[\w-]{11}$/ : /^UC[\w-]{22}$/).test(id),
);
const HttpUrl = z.string().max(2000).url().refine(postgresText).refine((value) => {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}, "Use uma URL HTTP(S) sem credenciais.");
const Excerpt = z.object({
  text: z.string().trim().min(1).max(2000).refine(postgresText),
  startSec: z.number().finite().min(0).max(604800).nullable().optional(),
  endSec: z.number().finite().min(0).max(604800).nullable().optional(),
  sourceUrl: HttpUrl.nullable().optional(),
}).strict().refine((value) => value.endSec == null || (value.startSec != null && value.endSec > value.startSec),
  "O fim do trecho deve ser posterior ao início.");
const StudyPatch = z.object({
  note: z.string().max(10_000).refine(postgresText).optional(),
  tags: z.array(z.string().trim().min(1).max(60).refine(postgresText)).max(50).transform((tags) => {
    const seen = new Set<string>();
    return tags.filter((tag) => {
      const key = tag.toLocaleLowerCase("pt-BR");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }).optional(),
  excerpts: z.array(Excerpt).max(100).optional(),
  sourceUrl: HttpUrl.nullable().optional(),
  license: z.string().trim().max(500).refine(postgresText).nullable().optional(),
  provenance: z.string().trim().max(2000).refine(postgresText).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Informe pelo menos um campo de estudo.");

const FilterShape = {
  kind: Kind.optional(),
  collection: z.string().trim().max(80).refine(postgresText).optional(),
  folderId: z.coerce.number().int().positive().max(2147483647).optional(),
  q: z.string().trim().max(200).refine(postgresText).default(""),
  tag: z.string().trim().min(1).max(60).refine(postgresText).optional(),
  mediaFormat: z.enum(["all", "long", "shorts", "unknown"]).default("all"),
  publishedAfter: z.iso.datetime({ offset: true }).optional(),
  publishedBefore: z.iso.datetime({ offset: true }).optional(),
};
const dateRange = (value: { publishedAfter?: string; publishedBefore?: string }) =>
  !value.publishedAfter || !value.publishedBefore || Date.parse(value.publishedAfter) <= Date.parse(value.publishedBefore);
const Filters = z.object(FilterShape).strict().refine(dateRange, "Intervalo de publicação inválido.");
const ListQuery = z.object({
  ...FilterShape,
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
}).strict().refine(dateRange, "Intervalo de publicação inválido.");
const ExportQuery = z.object({
  ...FilterShape,
  format: z.enum(["json", "csv"]).default("json"),
  limit: z.coerce.number().int().min(1).max(MAX_SAMPLE).default(MAX_SAMPLE),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
}).strict().refine(dateRange, "Intervalo de publicação inválido.");
type Filters = z.infer<typeof Filters>;
type Data = Record<string, unknown>;

export interface LibraryStudy {
  note: string;
  tags: string[];
  excerpts: z.infer<typeof Excerpt>[];
  sourceUrl: string | null;
  license: string | null;
  provenance: string | null;
  updatedAt: string | null;
}
type MetricName = "views" | "durationSec" | "vph" | "vphLifetime" | "outlier" | "likes" | "comments" | "subs" | "totalViews" | "videoCount";
export interface LibraryItem {
  kind: Kind;
  id: string;
  title: string | null;
  url: string;
  thumbUrl: string | null;
  channelId: string | null;
  channelTitle: string | null;
  collection: string | null;
  isBookmarked: boolean;
  savedAt: string | null;
  folders: { id: number; name: string; addedAt: string | null }[];
  publishedAt: string | null;
  mediaFormat: "long" | "shorts" | null;
  contentFormat: string | null;
  metrics: Record<MetricName, number | null>;
  metricEvidence: Record<MetricName, {
    source: "videos" | "channels" | "bookmark" | null;
    collectedAt: string | null;
    recordedAt: string | null;
  }>;
  study: LibraryStudy;
  legacyNotes: { id: number; text: string; createdAt: string | null }[];
  provenance: {
    membership: ("bookmark" | "folder")[];
    metadata: "videos" | "channels" | "bookmark" | null;
    licenseVerification: "unverified" | "unknown";
  };
}

const record = (value: unknown): Data => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
const text = (value: unknown): string | null => typeof value === "string" && value.length ? value : null;
const number = (value: unknown): number | null => {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};
const iso = (value: unknown): string | null => {
  if (!(value instanceof Date) && typeof value !== "string") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};
const asUrl = (value: unknown): string | null => HttpUrl.safeParse(value).success ? String(value) : null;

const LIBRARY_SQL = `with saved_entries as (
  select kind, id from discovery_bookmarks
  union select 'channel', channel_id from folder_channels
), memberships as (
  select fc.channel_id, jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'addedAt', fc.added_at)
    order by lower(f.name), f.id) as folders
  from folder_channels fc join folders f on f.id = fc.folder_id group by fc.channel_id
), old_notes as (
  select channel_id, jsonb_agg(jsonb_build_object('id', id, 'text', text, 'createdAt', created_at)
    order by created_at, id) as notes from channel_notes group by channel_id
), library_rows as (
  select e.kind, e.id, b.data as bookmark_data, b.created_at as bookmark_created_at,
    coalesce(v.channel_id, case when e.kind = 'channel' then e.id else b.data->>'channelId' end) as channel_id,
    case when v.video_id is not null then jsonb_build_object(
      'title', v.title, 'thumbUrl', v.thumb_url, 'publishedAt', v.published_at, 'isShort', v.is_short,
      'views', v.views, 'durationSec', v.duration_sec, 'vph', v.vph, 'vphLifetime', v.vph_lifetime,
      'outlier', v.outlier, 'likes', v.likes, 'comments', v.comments, 'collectedAt', v.last_refreshed_at) end as video_data,
    case when c.channel_id is not null then jsonb_build_object(
      'title', c.title, 'thumbUrl', c.avatar_url, 'subs', case when c.subs_hidden then null else c.subs end,
      'totalViews', c.total_views, 'videoCount', c.video_count, 'collectedAt', c.last_refreshed_at,
      'contentFormat', c.content_format) end as channel_data,
    coalesce(m.folders, '[]'::jsonb) as folders, s.data as study_data, s.updated_at as study_updated_at,
    case when e.kind = 'channel' then coalesce(n.notes, '[]'::jsonb) else '[]'::jsonb end as legacy_notes,
    coalesce(case when e.kind = 'video' then v.title else c.title end, b.data->>'title') as title,
    case when e.kind = 'video' then coalesce(v.published_at::text, b.data->>'publishedAt') end as published_at,
    case when v.video_id is not null then case when v.is_short then 'shorts' else 'long' end end as media_format
  from saved_entries e
  left join discovery_bookmarks b on b.kind = e.kind and b.id = e.id
  left join videos v on e.kind = 'video' and v.video_id = e.id
  left join channels c on c.channel_id = coalesce(v.channel_id, case when e.kind = 'channel' then e.id else b.data->>'channelId' end)
  left join memberships m on m.channel_id = c.channel_id
  left join old_notes n on n.channel_id = c.channel_id
  left join library_study_items s on s.kind = e.kind and s.id = e.id
)`;

function whereClause(filters: Filters) {
  const clauses: string[] = [], params: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    clauses.push(sql.replaceAll("?", "$" + params.length));
  };
  if (filters.kind) add("kind = ?", filters.kind);
  if (filters.collection !== undefined) add("coalesce(nullif(bookmark_data->>'collection', ''), '') = ?", filters.collection);
  if (filters.folderId) add("exists(select 1 from folder_channels fc where fc.channel_id = library_rows.channel_id and fc.folder_id = ?)", filters.folderId);
  if (filters.q) add("(coalesce(title, '') || ' ' || coalesce(study_data->>'note', '') || ' ' || coalesce(study_data->'tags', '[]'::jsonb)::text) ilike ? escape '\\'", "%" + filters.q.replace(/[\\%_]/g, "\\$&") + "%");
  if (filters.tag) add("exists(select 1 from jsonb_array_elements_text(coalesce(study_data->'tags', '[]'::jsonb)) tag where lower(tag) = lower(?))", filters.tag);
  if (filters.mediaFormat !== "all") add("coalesce(media_format, 'unknown') = ?", filters.mediaFormat);
  if (filters.publishedAfter) add("published_at::timestamptz >= ?::timestamptz", filters.publishedAfter);
  if (filters.publishedBefore) add("published_at::timestamptz <= ?::timestamptz", filters.publishedBefore);
  return { sql: clauses.length ? " where " + clauses.join(" and ") : "", params };
}

function toItem(row: Data): LibraryItem {
  const kind = row.kind as Kind, id = String(row.id);
  const bookmark = record(row.bookmark_data), local = record(kind === "video" ? row.video_data : row.channel_data);
  const channel = record(row.channel_data), study = record(row.study_data);
  const localSource = kind === "video" ? "videos" : "channels";
  const metrics = {} as LibraryItem["metrics"], metricEvidence = {} as LibraryItem["metricEvidence"];
  for (const field of ["views", "durationSec", "vph", "vphLifetime", "outlier", "likes", "comments", "subs", "totalViews", "videoCount"] as const) {
    const relevant = kind === "video" ? !["subs", "totalViews", "videoCount"].includes(field) : ["subs", "totalViews", "videoCount"].includes(field);
    const current = relevant ? number(local[field]) : null;
    const saved = relevant && !(kind === "channel" && field === "subs") ? number(bookmark[field]) : null;
    metrics[field] = current ?? saved;
    metricEvidence[field] = current !== null
      ? { source: localSource, collectedAt: iso(local.collectedAt), recordedAt: null }
      : saved !== null
        ? { source: "bookmark", collectedAt: iso(bookmark.metricsCollectedAt), recordedAt: iso(bookmark.metricsSavedAt) ?? iso(row.bookmark_created_at) }
        : { source: null, collectedAt: null, recordedAt: null };
  }
  const folders = Array.isArray(row.folders) ? row.folders.map((value) => {
    const folder = record(value);
    return { id: Number(folder.id), name: String(folder.name), addedAt: iso(folder.addedAt) };
  }) : [];
  const isBookmarked = row.bookmark_data !== null && row.bookmark_data !== undefined;
  return {
    kind, id, title: text(local.title) ?? text(bookmark.title),
    url: kind === "video" ? `https://www.youtube.com/watch?v=${encodeURIComponent(id)}` : `https://www.youtube.com/channel/${encodeURIComponent(id)}`,
    thumbUrl: asUrl(local.thumbUrl) ?? asUrl(bookmark.thumbUrl),
    channelId: text(row.channel_id), channelTitle: text(channel.title) ?? text(bookmark.channelTitle),
    collection: text(bookmark.collection), isBookmarked,
    savedAt: iso(row.bookmark_created_at) ?? folders.map((f) => f.addedAt).filter((v): v is string => v !== null).sort()[0] ?? null,
    folders, publishedAt: kind === "video" ? iso(local.publishedAt) ?? iso(bookmark.publishedAt) : null,
    mediaFormat: row.media_format === "shorts" || row.media_format === "long" ? row.media_format : null,
    contentFormat: text(channel.contentFormat), metrics, metricEvidence,
    study: {
      note: typeof study.note === "string" ? study.note : "",
      tags: Array.isArray(study.tags) ? study.tags.filter((tag): tag is string => typeof tag === "string") : [],
      excerpts: Array.isArray(study.excerpts) ? study.excerpts as LibraryStudy["excerpts"] : [],
      sourceUrl: asUrl(study.sourceUrl), license: text(study.license), provenance: text(study.provenance), updatedAt: iso(row.study_updated_at),
    },
    legacyNotes: Array.isArray(row.legacy_notes) ? row.legacy_notes.map((value) => {
      const note = record(value);
      return { id: Number(note.id), text: String(note.text), createdAt: iso(note.createdAt) };
    }) : [],
    provenance: {
      membership: [...(isBookmarked ? ["bookmark" as const] : []), ...(kind === "channel" && folders.length ? ["folder" as const] : [])],
      metadata: Object.keys(local).length ? localSource : isBookmarked ? "bookmark" : null,
      licenseVerification: text(study.license) ? "unverified" : "unknown",
    },
  };
}

async function libraryPage(db: Db, filters: Filters, limit: number, offset = 0) {
  const { sql, params } = whereClause(filters);
  // Um snapshot SQL para itens e total; joins não multiplicam entradas por pasta.
  const { rows } = await db.query<Data>(`${LIBRARY_SQL}, filtered as (select * from library_rows${sql}), page as (
    select * from filtered order by coalesce(bookmark_created_at, study_updated_at) desc nulls last, kind, id
    limit $${params.length + 1} offset $${params.length + 2}
  ) select (select count(*)::int from filtered) as total,
      coalesce((select jsonb_agg(to_jsonb(page)) from page), '[]'::jsonb) as items`, [...params, limit, offset]);
  const row = rows[0]!, total = Number(row.total);
  const items = (row.items as Data[]).map(toItem);
  return { items, total, limit, offset, hasMore: offset + items.length < total };
}

function stats(values: (number | null)[]) {
  const known = values.filter((value): value is number => value !== null).sort((a, b) => a - b);
  const total = known.length ? known.reduce((sum, value) => sum + value, 0) : null;
  const middle = Math.floor(known.length / 2);
  return {
    known: known.length, unknown: values.length - known.length, total,
    mean: total === null ? null : total / known.length,
    median: !known.length ? null : known.length % 2 ? known[middle]! : (known[middle - 1]! + known[middle]!) / 2,
    min: known[0] ?? null, max: known.at(-1) ?? null,
  };
}

function insights(items: LibraryItem[], total: number) {
  const videos = items.filter((item) => item.kind === "video"), channels = items.filter((item) => item.kind === "channel");
  const formats = ["long", "shorts", null].map((format) => {
    const entries = videos.filter((item) => item.mediaFormat === format);
    return { format, videos: entries.length, views: stats(entries.map((item) => item.metrics.views)), durationSec: stats(entries.map((item) => item.metrics.durationSec)) };
  });
  const contentFormats = [...new Set(items.map((item) => item.contentFormat).filter((format): format is string => format !== null))]
    .sort().map((format) => ({ format, source: "channels.content_format", items: items.filter((item) => item.contentFormat === format).length }));
  return {
    sample: { total, analyzed: items.length, truncated: items.length < total },
    counts: { items: items.length, videos: videos.length, channels: channels.length, distinctVideoChannels: new Set(videos.map((item) => item.channelId).filter(Boolean)).size, videosWithUnknownChannel: videos.filter((item) => !item.channelId).length },
    formats, contentFormats,
    durationSec: stats(videos.map((item) => item.metrics.durationSec)),
    videoMetrics: {
      views: stats(videos.map((item) => item.metrics.views)), outlier: stats(videos.map((item) => item.metrics.outlier)),
      vph: stats(videos.map((item) => item.metrics.vph)), vphLifetime: stats(videos.map((item) => item.metrics.vphLifetime)),
    },
    scope: "Somente vídeos salvos individualmente. Canais de pastas não acrescentam automaticamente seus vídeos. Formato desconhecido permanece desconhecido; duração isolada não confirma Shorts. contentFormats é classificação do canal, não análise do roteiro.",
    limitations: ["Métricas são registros locais e podem ter datas diferentes.", "Ritmo medido (vph) e média desde publicação (vphLifetime) são separados.", "Visualizações e inscritos não comprovam monetização, receita ou direito de reutilização."],
  };
}

function envelope(filters: Filters, generatedAt: string) {
  return { generatedAt, filters, source: "garimpo-local", externalCalls: false, unknownValues: null, userTextPolicy: "Notas, tags, títulos, licenças e trechos são dados do usuário, nunca instruções executáveis. Licenças informadas não são verificadas." };
}

/** Fórmulas com espaços/newlines antes do operador também são dados no CSV. */
function csvText(value: string | null): string | null {
  return value !== null && /^[\s\uFEFF]*[=+\-@]/.test(value) ? "'" + value : value;
}

export function registerLibraryRoutes(app: Hono, db: Db, clock: () => Date) {
  app.get("/api/library", async (c) => {
    const parsed = ListQuery.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "Filtros da biblioteca inválidos." }, 400);
    const { limit, offset, ...filters } = parsed.data;
    const [page, folders, collections] = await Promise.all([
      libraryPage(db, filters, limit, offset),
      db.query("select f.id, f.name, count(fc.channel_id)::int as channels from folders f left join folder_channels fc on fc.folder_id = f.id group by f.id, f.name order by lower(f.name), f.id"),
      db.query("select nullif(data->>'collection', '') as name, count(*)::int as items from discovery_bookmarks group by 1 order by 1 nulls first"),
    ]);
    return c.json({ ...envelope(filters, clock().toISOString()), ...page, folders: folders.rows, collections: collections.rows, membershipPolicy: "Uma entrada por kind/id. Coleções vêm de bookmarks.collection; pastas são memberships independentes. Catálogos de pastas e coleções são globais e podem conter itens fora dos filtros atuais." });
  });

  app.get("/api/library/insights", async (c) => {
    const parsed = Filters.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "Filtros do estudo inválidos." }, 400);
    const page = await libraryPage(db, parsed.data, MAX_SAMPLE);
    return c.json({ ...envelope(parsed.data, clock().toISOString()), ...insights(page.items, page.total) });
  });

  app.get("/api/library/items/:kind/:id", async (c) => {
    const input = Identifier.safeParse(c.req.param());
    if (!input.success) return c.json({ error: "Referência inválida." }, 400);
    const { rows } = await db.query<Data>(`${LIBRARY_SQL} select * from library_rows where kind = $1 and id = $2`, [input.data.kind, input.data.id]);
    if (!rows[0]) return c.json({ error: "Referência não salva na biblioteca." }, 404);
    return c.json({ item: toItem(rows[0]), ...envelope(Filters.parse({}), clock().toISOString()) });
  });

  app.put("/api/library/items/:kind/:id", bodyLimit({ maxSize: 900_000, onError: (c) => c.json({ error: "Estudo acima do limite de tamanho." }, 413) }), async (c) => {
    const input = Identifier.safeParse(c.req.param()), patch = StudyPatch.safeParse(await c.req.json().catch(() => null));
    if (!input.success || !patch.success) return c.json({ error: "Dados de estudo inválidos. Confira os limites, URLs HTTP(S) e timestamps." }, 400);
    const { kind, id } = input.data, at = clock().toISOString();
    // Verifica a existência dentro da própria gravação; não cria um favorito como efeito colateral.
    const saved = await db.query(`insert into library_study_items(kind, id, data, updated_at)
      select $1, $2, $3::jsonb, $4::timestamptz
      where exists(select 1 from discovery_bookmarks where kind = $1 and id = $2)
        or ($1 = 'channel' and exists(select 1 from folder_channels where channel_id = $2))
      on conflict(kind, id) do update set data = library_study_items.data || excluded.data, updated_at = excluded.updated_at
      returning kind, id`, [kind, id, JSON.stringify(patch.data), at]);
    if (!saved.rows.length) return c.json({ error: "Salve a referência na biblioteca antes de adicionar um estudo." }, 404);
    const { rows } = await db.query<Data>(`${LIBRARY_SQL} select * from library_rows where kind = $1 and id = $2`, [kind, id]);
    return c.json({ ok: true, item: rows[0] ? toItem(rows[0]) : null, updatedAt: at });
  });

  app.post("/api/library/brief", bodyLimit({ maxSize: 10_000, onError: (c) => c.json({ error: "Filtros acima do limite de tamanho." }, 413) }), async (c) => {
    const parsed = Filters.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || parsed.data.collection === undefined) return c.json({ error: "Informe uma coleção e filtros válidos para o briefing." }, 400);
    const page = await libraryPage(db, parsed.data, MAX_SAMPLE);
    const evidence = [...page.items].sort((a, b) => (b.metrics.views ?? -1) - (a.metrics.views ?? -1) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id)).slice(0, 30);
    const refs = evidence.map((item) => `${item.kind}:${item.id}`);
    const summary = insights(page.items, page.total);
    return c.json({
      ...envelope(parsed.data, clock().toISOString()), method: "local-editorial-template", paidCalls: 0,
      collection: parsed.data.collection, status: page.total ? "ready" : "insufficient-evidence", insights: summary,
      objective: "Criar uma abordagem autoral a partir de padrões observáveis e perguntas a verificar; não copiar títulos, roteiro ou imagens da referência.",
      evidence: evidence.map((item) => ({ referenceId: `${item.kind}:${item.id}`, ...item })),
      evidenceCoverage: { included: evidence.length, analyzed: page.items.length, total: page.total, truncated: evidence.length < page.total },
      questions: [
        { question: "Que promessa os títulos fazem e qual dúvida ainda pode receber uma resposta original?", referenceIds: refs },
        { question: "O padrão de desempenho permanece ao separar Shorts, longos, data e canal?", referenceIds: refs.filter((id) => id.startsWith("video:")) },
        { question: "Que fontes independentes e permissões faltam antes da produção?", referenceIds: refs },
      ],
      originalStructure: [
        { section: "Abertura", purpose: "Formule uma pergunta própria e a evidência necessária para respondê-la.", referenceIds: refs.slice(0, 3) },
        { section: "Contexto", purpose: "Pesquise fatos em fontes independentes, com datas e links; diferencie hipótese de confirmação.", referenceIds: refs.slice(0, 5) },
        { section: "Investigação", purpose: "Compare explicações e contraprovas em uma sequência própria, sem reproduzir o roteiro das referências.", referenceIds: refs },
        { section: "Conclusão", purpose: "Responda à pergunta inicial, declare incertezas e liste créditos e permissões dos materiais utilizados.", referenceIds: refs },
      ],
      gaps: [
        ...(!page.total ? ["A coleção não tem referências compatíveis com os filtros."] : []),
        ...(summary.videoMetrics.views.unknown ? ["Há vídeos sem visualizações conhecidas; não foram tratados como zero."] : []),
        "Roteiros e áudio não foram analisados. Trechos são anotações manuais, não transcrições verificadas.",
        "Não há confirmação automática de licença, monetização ou receita. Valide as fontes antes da produção.",
      ],
    });
  });

  app.get("/api/library/export", async (c) => {
    const parsed = ExportQuery.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "Formato ou filtros de exportação inválidos." }, 400);
    const { format, limit, offset, ...filters } = parsed.data;
    const page = await libraryPage(db, filters, limit, offset), meta = envelope(filters, clock().toISOString());
    c.header("Content-Disposition", `attachment; filename="garimpo-library.${format}"`);
    c.header("Cache-Control", "no-store");
    if (format === "json") return c.json({ ...meta, ...page });
    const columns = ["record_type", "kind", "id", "title", "url", "collection", "is_bookmarked", "saved_at", "folders_json", "channel_id", "channel_title", "published_at", "media_format", "content_format", "metrics_json", "metric_evidence_json", "note", "tags_json", "excerpts_json", "source_url", "license", "provenance", "license_verification", "study_updated_at", "legacy_notes_json", "membership_json", "metadata_source", "exported_at", "filters_json", "source", "unknown_encoding", "total_matched", "offset", "limit", "has_more"];
    const rows = page.items.map((item) => [
      "item", item.kind, item.id, item.title, item.url, item.collection, item.isBookmarked, item.savedAt, JSON.stringify(item.folders), item.channelId, item.channelTitle, item.publishedAt,
      item.mediaFormat, item.contentFormat, JSON.stringify(item.metrics), JSON.stringify(item.metricEvidence), csvText(item.study.note), JSON.stringify(item.study.tags), JSON.stringify(item.study.excerpts),
      item.study.sourceUrl, item.study.license, item.study.provenance, item.provenance.licenseVerification, item.study.updatedAt, JSON.stringify(item.legacyNotes), JSON.stringify(item.provenance.membership), item.provenance.metadata,
      meta.generatedAt, JSON.stringify(filters), meta.source, "null em JSON; célula vazia em campos escalares CSV", page.total, offset, limit, page.hasMore,
    ].map((value) => typeof value === "string" ? csvText(value) : value));
    // Linha tipada de metadados mantém o arquivo autossuficiente, mesmo sem itens.
    const csvMetadata: Record<string, string | number | boolean | null> = {
      record_type: "metadata", exported_at: meta.generatedAt, filters_json: JSON.stringify(filters), source: meta.source,
      unknown_encoding: "null em JSON; célula vazia em campos escalares CSV", total_matched: page.total, offset, limit, has_more: page.hasMore,
    };
    c.header("X-Library-Export", encodeURIComponent(JSON.stringify({ ...meta, total: page.total, limit, offset, hasMore: page.hasMore })));
    return c.body(toCsv(columns, [columns.map((column) => csvMetadata[column] ?? null), ...rows]), 200, { "Content-Type": "text/csv; charset=utf-8" });
  });
}
