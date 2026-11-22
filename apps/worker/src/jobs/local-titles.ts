import type { Db } from "../db/client";

export function localTitleMold(raw: string): { template: string; trigger: string } | null {
  const title = raw.replace(/#[\p{L}\p{N}_]+/gu, "").replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").replace(/\s+/g, " ").trim();
  if (!title) return null;
  const rules: [RegExp, string, string][] = [
    [/^\d+\s+(coisas|motivos|detalhes|dicas|things|reasons|details|tips|cosas|razones|detalles|choses|détails)\b.+/iu, "[NÚMERO] $1 sobre [TEMA]", "lista"],
    [/^(como|how to|comment|cómo|wie man|как)\s+.+/iu, "$1 [AÇÃO]", "tutorial"],
    [/^(por que|por qué|why|pourquoi|warum|почему)\s+.+/iu, "$1 [ACONTECIMENTO]?", "curiosidade"],
    [/^(o que acontece|o que aconteceu|what happens|what happened|qué pasa|qué pasó|que se passe-t-il)\s+.+/iu, "$1 com [TEMA]?", "curiosidade"],
    [/^.+?\s+(vs\.?|versus)\s+.+/iu, "[OPÇÃO A] $1 [OPÇÃO B]", "comparacao"],
    [/^.{2,80}?\s*[:|–—]\s*.+$/u, "[TEMA]: [PROMESSA]", "outro"],
    [/^(a verdade sobre|the truth about|la verdad sobre|la vérité sur)\s+.+/iu, "$1 [TEMA]", "segredo"],
  ];
  for (const [pattern, replacement, trigger] of rules) {
    if (pattern.test(title)) return { template: title.replace(pattern, replacement), trigger };
  }
  const lead = /^(até onde|quanto tempo|quanto custa|quanto ci vorrà|tudo sobre|everything about|todo sobre|tout sur|was passiert)\b/iu.exec(title)?.[0];
  if (lead) return { template: `${lead} [TEMA]${title.endsWith("?") ? "?" : ""}`, trigger: "curiosidade" };
  if (title.endsWith("?")) return { template: "[PERGUNTA SOBRE O TEMA]?", trigger: "curiosidade" };
  return null;
}

export async function analyzeLocalTitles(db: Db, opts: { limit: number; minOutlier: number; nicheId?: number | null; now: Date }) {
  const { rows } = await db.query<{ video_id: string; title: string }>(
    `select v.video_id, v.title from videos v join channels c using (channel_id)
     where c.status = 'active' and v.title_analyzed_at is null and v.local_title_analyzed_at is null
       and v.published_at >= $1::timestamptz and v.published_at <= $2::timestamptz
       and (v.outlier >= $3 or v.views >= 5000)
       and ($4::int is null or c.niche_id = $4::int)
     order by v.outlier desc nulls last, v.views desc nulls last limit $5`,
    [new Date(opts.now.getTime() - 365 * 86_400_000).toISOString(), opts.now.toISOString(), opts.minOutlier, opts.nicheId ?? null, opts.limit],
  );
  const analyses = rows.map((r) => {
    const mold = localTitleMold(r.title);
    return { video_id: r.video_id, template: mold?.template ?? null, trigger: mold?.trigger ?? null };
  });
  if (analyses.length) await db.query(
    `update videos v set title_template = x.template, title_trigger = x.trigger, local_title_analyzed_at = $2::timestamptz
     from jsonb_to_recordset($1::jsonb) x(video_id text, template text, trigger text)
     where v.video_id = x.video_id and v.title_analyzed_at is null`,
    [JSON.stringify(analyses), opts.now.toISOString()],
  );
  return { scanned: rows.length, analyzed: analyses.filter((a) => a.template).length };
}
