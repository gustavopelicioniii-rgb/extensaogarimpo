import type { Hono } from "hono";
import { z } from "zod";
import {
  buildEvidenceOpportunities, opportunityAudioLanguage, OPPORTUNITY_THRESHOLDS,
  type OpportunityFeedback, type OpportunityFilters, type OpportunityInput,
} from "@minerador/core";
import type { Db } from "../db/client";
import { VIDEO_SELECT, toVideoCard } from "../db/panel-repo";

const SAMPLE_LIMIT = 2500;
const Flag = z.enum(["0", "1"]).default("0").transform(value => value === "1");
const Query = z.object({
  language: z.string().trim().regex(/^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/iu)
    .refine(value => opportunityAudioLanguage(value) !== null).transform(opportunityAudioLanguage).optional(),
  days: z.coerce.number().int().min(1).max(365).default(90),
  faceless: z.enum(["all", "1", "0", "unknown"]).default("all"),
  unknown: Flag,
  format: z.enum(["all", "long", "shorts"]).default("long"),
  limit: z.coerce.number().int().min(1).max(30).default(12),
  includeDismissed: Flag,
}).strict();

function validKey(key: string): boolean {
  const match = /^opp:v1:([a-z]{2,3}|unknown):(lexical|subniche|niche):(.+)$/u.exec(key);
  if (!match) return false;
  try {
    const anchor = decodeURIComponent(match[3]!);
    return anchor.length <= 100 && /\p{L}/u.test(anchor) && /^[\p{L}\p{N}]+(?: [\p{L}\p{N}]+)*$/u.test(anchor) &&
      anchor === anchor.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase() && encodeURIComponent(anchor) === match[3];
  } catch { return false; }
}

const Feedback = z.object({
  key: z.string().max(1000).refine(validKey),
  action: z.enum(["saved", "dismissed", "interested"]),
  reason: z.string().trim().max(1000).nullable().optional(),
}).strict();

type FeedbackRow = { opportunity_key: string; action: OpportunityFeedback["action"]; reason: string | null; updated_at: string | Date };
const feedbackValue = (row: FeedbackRow): OpportunityFeedback => ({
  action: row.action, reason: row.reason, updatedAt: new Date(row.updated_at).toISOString(),
});

/**
 * Instala somente as duas rotas. Autenticação segue os middlewares do app hospedeiro.
 * Não executa migrations nem coleta: aplicar 20261124000005 antes de registrar em produção.
 * unknown=1 amplia filtros estritos somente para desconhecidos, nunca para valores opostos.
 */
export function registerOpportunityRoutes(app: Hono, db: Db, clock: () => Date): void {
  app.get("/api/opportunities", async c => {
    const parsed = Query.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "Filtros de oportunidades inválidos." }, 400);
    const filters: OpportunityFilters = { ...parsed.data, language: parsed.data.language ?? null };
    const now = clock(), params: unknown[] = [new Date(now.getTime() - filters.days * 86400000).toISOString(), now.toISOString()];
    const conditions = ["c.status = 'active'", "v.published_at between $1::timestamptz and $2::timestamptz", "(v.live_status is null or v.live_status = 'none')"];
    const bind = (value: unknown) => { params.push(value); return `$${params.length}`; };
    const rawLanguage = "replace(lower(trim(v.default_audio_language)), '_', '-')";
    const primaryLanguage = `split_part(${rawLanguage}, '-', 1)`;
    const language = `(case when ${rawLanguage} ~ '^[a-z]{2,3}(-[a-z0-9]{2,8})*$' and ${primaryLanguage} not in ('und','zxx','mul') then ${primaryLanguage} else null end)`;
    const classified = `(c.is_faceless is not null and (c.faceless_source = 'manual' or (c.faceless_source = 'ai' and c.faceless_confidence between ${OPPORTUNITY_THRESHOLDS.minFacelessConfidence} and 1)))`;
    const faceless = `(case when ${classified} then c.is_faceless else null end)`;
    if (filters.language) conditions.push(`(${language} = ${bind(filters.language)}${filters.unknown ? ` or ${language} is null` : ""})`);
    if (filters.faceless === "unknown") conditions.push(`${faceless} is null`);
    else if (filters.faceless !== "all") conditions.push(`(${faceless} = ${bind(filters.faceless === "1")}::boolean${filters.unknown ? ` or ${faceless} is null` : ""})`);
    if (filters.format !== "all") conditions.push(`((v.duration_sec > 0 and v.is_short = ${bind(filters.format === "shorts")}::boolean)${filters.unknown ? " or coalesce(v.duration_sec,0) <= 0" : ""})`);
    // Seleciona primeiro um vídeo de cada canal, depois os demais. Filtros precedem o limite.
    // Não privilegia apenas maior view count, nem descarta contraexemplos por desempenho.
    const select = `with candidates as (
      select v.video_id, v.published_at, row_number() over (partition by v.channel_id order by
        (v.last_refreshed_at between $2::timestamptz - interval '72 hours' and $2::timestamptz) desc nulls last,
        v.outlier desc nulls last, v.published_at desc, v.video_id) as sample_rank
      from videos v join channels c using(channel_id) where ${conditions.join(" and ")}
    ), sampled as (
      select * from candidates order by sample_rank, published_at desc, video_id limit ${bind(SAMPLE_LIMIT + 1)}
    ) select card.*, v.description as opportunity_description, c.subniche, c.content_format, c.faceless_source, c.faceless_confidence
      from (${VIDEO_SELECT}) card join sampled on sampled.video_id = card.video_id
      join videos v on v.video_id = card.video_id join channels c on c.channel_id = card.channel_id
      order by sampled.sample_rank, sampled.published_at desc, sampled.video_id`;
    const [result, saved] = await Promise.all([
      db.query(select, params),
      db.query<FeedbackRow>("select opportunity_key,action,reason,updated_at from opportunity_feedback"),
    ]);
    const inputs: OpportunityInput[] = result.rows.slice(0, SAMPLE_LIMIT).map(row => ({
      video: toVideoCard(row), description: row.opportunity_description == null ? null : String(row.opportunity_description),
      audioLanguage: row.default_audio_language == null ? null : String(row.default_audio_language),
      subniche: row.subniche == null ? null : String(row.subniche),
      contentFormat: row.content_format == null ? null : String(row.content_format),
      facelessSource: row.faceless_source == null ? null : String(row.faceless_source),
      facelessConfidence: row.faceless_confidence == null ? null : Number(row.faceless_confidence),
    }));
    return c.json(buildEvidenceOpportunities(inputs, filters, now,
      new Map(saved.rows.map(row => [row.opportunity_key, feedbackValue(row)])),
      { truncated: result.rows.length > SAMPLE_LIMIT, limit: SAMPLE_LIMIT }));
  });

  app.post("/api/opportunities/feedback", async c => {
    const parsed = Feedback.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Preferência de oportunidade inválida." }, 400);
    const { key, action } = parsed.data, reason = parsed.data.reason || null;
    const { rows } = await db.query<FeedbackRow>(`insert into opportunity_feedback(opportunity_key,action,reason,created_at,updated_at)
      values($1,$2,$3,$4,$4) on conflict(opportunity_key) do update set
        action=excluded.action, reason=excluded.reason,
        updated_at=case when opportunity_feedback.action is distinct from excluded.action or opportunity_feedback.reason is distinct from excluded.reason
          then excluded.updated_at else opportunity_feedback.updated_at end
      returning opportunity_key,action,reason,updated_at`, [key, action, reason, clock().toISOString()]);
    return c.json({ ok: true, key, feedback: feedbackValue(rows[0]!) });
  });
}
