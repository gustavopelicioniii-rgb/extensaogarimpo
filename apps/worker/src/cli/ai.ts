import { auditChannelLabel, DAY_MS, LABEL_ISSUE_TEXT, type LabelIssue } from "@minerador/core";
import {aiConfigured,aiProvider} from "../ai/openrouter";
import { aiUsageSince, channelsForLabelAudit, channelsForReview, channelsToClassify, listMolds, setFacelessManual } from "../db/ai-repo";
import type { Db } from "../db/client";
import { consolidateNiches, findNiche, type NicheMerge } from "../db/discovery-repo";
import { findChannels, getRules, listChannels, type ChannelView } from "../db/repo";
import { classifyChannels, type AiContext, type ClassifyResult } from "../jobs/classify";
import { findSimilarChannels } from "../jobs/similar";
import { analyzeTitles } from "../jobs/titles";
import { analyzeLocalTitles } from "../jobs/local-titles";
import { cut, fmtN, fmtX, numFlag, printChannels, strFlag, type Args } from "./util";

const usd = (n: number | null) => (n === null ? "?" : `US$ ${n.toFixed(n < 1 ? 4 : 2).replace(".", ",")}`);

async function nicheIdOf(db: Db, args: Args): Promise<number | undefined> {
  const name = strFlag(args, "niche");
  if (!name) return undefined;
  const n = await findNiche(db, name);
  if (!n) throw new Error(`Nicho "${name}" não existe. Veja: npm run worker -- niche`);
  return n.id;
}

async function resolveChannelIds(db: Db, refs: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const ref of refs) {
    const [c] = await findChannels(db, ref, 1);
    if (!c) throw new Error(`Canal "${ref}" não está na base.`);
    ids.push(c.channel_id);
  }
  return ids;
}

export function printClassify(r: ClassifyResult) {
  console.log(
    `Classificados ${r.classified} canais (${r.faceless} sem rosto)` +
      (r.errors.length ? `, ${r.errors.length} com erro` : "") +
      ` · custo estimado ${usd(r.costUsd)}`,
  );
  if (r.stoppedByBudget) console.log("⚠ Parado pelo orçamento diário (regra aiDailyBudgetUsd).");
}

/** Classifica canais recém-adicionados (usado por `discover … --classify`). */
export async function classifyIds(aiFactory: () => Promise<AiContext>, ids: string[]) {
  if (!ids.length) return;
  console.log(`\nClassificando ${ids.length} canais novos com IA…`);
  printClassify(await classifyChannels(await aiFactory(), ids));
}

export async function aiCommand(db: Db, aiFactory: () => Promise<AiContext>, rest: string[], args: Args) {
  const [sub, ...params] = rest;
  switch (sub) {
    case "classify": {
      const ctx = await aiFactory();
      const ids = params.length
        ? await resolveChannelIds(db, params)
        : await channelsToClassify(db, numFlag(args, "limit", ctx.rules.aiMaxChannelsPerRun), args.flags.has("force"));
      if (!ids.length) {
        console.log("Nenhum canal para classificar (use --force para refazer).");
        return;
      }
      // Modelo local não tem limite diário: o --limit pedido no terminal vale por inteiro.
      // No OpenRouter gratuito o teto do lote continua protegendo a cota grátis.
      const run = aiProvider() === "ollama" ? { ...ctx, rules: { ...ctx.rules, aiMaxChannelsPerRun: Math.max(ctx.rules.aiMaxChannelsPerRun, ids.length) } } : ctx;
      const minutes = numFlag(args, "minutes", 0);
      if (minutes > 0) {
        // Madrugada (scripts/classificar-noite.ps1): um canal por vez até o prazo; o resto fica para a próxima noite.
        const deadline = Date.now() + minutes * 60_000;
        let done = 0, faceless = 0, failures = 0;
        console.log(`Classificando até ${ids.length} canais com ${ctx.llm.model} por até ${minutes} minutos…`);
        for (const id of ids) {
          if (Date.now() >= deadline) break;
          try {
            const r = await classifyChannels({ ...run, rules: { ...run.rules, aiMaxChannelsPerRun: Math.max(run.rules.aiMaxChannelsPerRun, 1) } }, [id]);
            done += r.classified;
            faceless += r.faceless;
            failures += r.errors.length;
            if (r.stoppedByBudget) break;
          } catch (error) {
            failures++;
            console.log(`Falhou em ${id}: ${(error as Error).message}`);
          }
        }
        console.log(`Classificados ${done} canais (${faceless} sem rosto), ${failures} falhas, ${ids.length - done - failures} ficam para a próxima.`);
        return;
      }
      console.log(`Classificando ${ids.length} canais com ${ctx.llm.model}…`);
      printClassify(await classifyChannels(run, ids));
      return;
    }
    case "niches": {
      const dry = args.flags.has("dry-run");
      const plan = await consolidateNiches(db, dry);
      const byTarget = new Map<string, NicheMerge[]>();
      for (const m of plan) byTarget.set(m.to, [...(byTarget.get(m.to) ?? []), m]);
      for (const [to, list] of [...byTarget].sort((a, b) => a[0].localeCompare(b[0], "pt-BR")))
        console.log(`${to} ← ${list.map((m) => `${m.from} (${m.channels})`).join(", ")}`);
      console.log(`${dry ? "Plano: " : ""}${plan.length} nichos ${dry ? "seriam juntados" : "juntados"} em ${byTarget.size} nichos-mãe.`);
      return;
    }
    case "audit": {
      const rows = await channelsForLabelAudit(db, strFlag(args, "niche") ?? null);
      const limit = numFlag(args, "limit", 50);
      const found: { title: string; niche: string | null; subniche: string | null; issues: LabelIssue[] }[] = [];
      const count: Partial<Record<LabelIssue, number>> = {};
      for (const r of rows) {
        const issues = auditChannelLabel({ title: r.title, niche: r.niche, subniche: r.subniche, contentFormat: r.content_format, videoTitles: r.video_titles });
        if (!issues.length) continue;
        found.push({ title: r.title, niche: r.niche, subniche: r.subniche, issues });
        for (const i of issues) count[i] = (count[i] ?? 0) + 1;
      }
      for (const f of found.slice(0, limit))
        console.log(`  ${cut(f.title, 32).padEnd(32)} ${(f.niche ?? "-").padEnd(24)} ${cut(f.subniche ?? "-", 26).padEnd(26)} ${f.issues.map((i) => LABEL_ISSUE_TEXT[i]).join("; ")}`);
      if (found.length > limit) console.log(`  … e mais ${found.length - limit} (use --limit N)`);
      console.log(`${rows.length} canais conferidos, ${found.length} com suspeita.`);
      for (const [k, v] of Object.entries(count)) console.log(`  ${LABEL_ISSUE_TEXT[k as LabelIssue]}: ${v}`);
      return;
    }
    case "titles": {
      if (args.flags.has("local") || !aiConfigured()) {
        const rules = await getRules(db);
        const r = await analyzeLocalTitles(db, { limit: Math.min(500, Math.floor(numFlag(args, "limit", 200))), minOutlier: numFlag(args, "min", rules.aiTitleMinOutlier), nicheId: await nicheIdOf(db, args), now: new Date() });
        console.log(`Modo local: ${r.analyzed} moldes extraídos de ${r.scanned} títulos. Veja: npm run worker -- molds --min-count 1`);
        return;
      }
      const ctx = await aiFactory();
      const r = await analyzeTitles(ctx, {
        limit: numFlag(args, "limit", 200),
        minOutlier: numFlag(args, "min", ctx.rules.aiTitleMinOutlier),
        nicheId: await nicheIdOf(db, args),
      });
      console.log(`Moldes extraídos de ${r.analyzed} títulos em ${r.batches} lotes${r.errors.length ? ` (${r.errors.length} lotes com erro)` : ""}.`);
      if (r.stoppedByBudget) console.log("⚠ Parado pelo orçamento diário (regra aiDailyBudgetUsd).");
      console.log("Veja os resultados com: npm run worker -- molds");
      return;
    }
    case "usage": {
      const days = numFlag(args, "days", 30);
      const rows = await aiUsageSince(db, new Date(Date.now() - days * DAY_MS));
      if (!rows.length) console.log("Nenhum uso de IA registrado.");
      let total = 0;
      for (const r of rows) {
        total += r.cost_usd ?? 0;
        console.log(
          `  ${r.day}  ${r.model.padEnd(20)} ${fmtN(r.requests).padStart(6)} chamadas  ${fmtN(r.input_tokens).padStart(11)} entrada  ` +
            `${fmtN(r.output_tokens).padStart(10)} saída  ${usd(r.cost_usd)}`,
        );
      }
      if (rows.length) console.log(`Total estimado em ${days} dias: ${usd(total)}`);
      return;
    }
    default:
      throw new Error("Uso: ai classify [canal...] [--limit N] [--force] | ai niches | ai audit [--niche X] [--limit 50] | ai titles [--min 2] [--niche X] | ai usage [--days 30]");
  }
}

export async function facelessCommand(db: Db, rest: string[]) {
  const [ref, value] = rest;
  const map: Record<string, boolean | null> = { sim: true, nao: false, não: false, auto: null };
  if (!ref || value === undefined || !(value in map)) throw new Error("Uso: faceless <canal> sim|nao|auto");
  const [c] = await findChannels(db, ref, 1);
  if (!c) throw new Error(`Canal "${ref}" não está na base.`);
  await setFacelessManual(db, c.channel_id, map[value]!);
  console.log(
    map[value] === null
      ? `${c.title}: volta para a IA (será reclassificado no próximo ai classify).`
      : `${c.title}: ${map[value] ? "sem rosto" : "com rosto"} (correção manual, a IA não altera).`,
  );
}

export async function reviewCommand(db: Db, args: Args) {
  // Só lê o banco: não precisa de credencial do Claude.
  const rows = await channelsForReview(db, (await getRules(db)).aiReviewMaxConfidence, numFlag(args, "limit", 20));
  if (!rows.length) {
    console.log("Nada para revisar: nenhuma classificação da IA com confiança baixa.");
    return;
  }
  console.log("Classificações da IA com pouca certeza (corrija com: faceless <canal> sim|nao):\n");
  for (const r of rows) {
    console.log(
      `  ${r.is_faceless ? "sem rosto" : "COM rosto"} ${String(Math.round((r.faceless_confidence ?? 0) * 100)).padStart(3)}%  ` +
        `${cut(r.title, 40).padEnd(40)} ${r.handle ?? r.channel_id}  ${fmtN(r.subs)} insc. · ${fmtX(r.max_outlier_30d)}`,
    );
    console.log(`        ${r.presenter ?? ""}: ${cut(r.faceless_reason, 110)}`);
    console.log(`        https://www.youtube.com/channel/${r.channel_id}/videos`);
  }
}

export async function moldsCommand(db: Db, args: Args) {
  const days = numFlag(args, "days", 90);
  const molds = await listMolds(db, {
    since: new Date(Date.now() - days * DAY_MS),
    minCount: numFlag(args, "min-count", 2),
    limit: numFlag(args, "limit", 20),
    nicheId: await nicheIdOf(db, args),
  });
  if (!molds.length) {
    console.log("Nenhum molde ainda. Rode: npm run worker -- ai titles   (ou use --min-count 1)");
    return;
  }
  console.log(`\nMoldes de título dos últimos ${days} dias, pelo outlier médio:\n`);
  for (const m of molds) {
    console.log(
      `  ${fmtX(m.avg_outlier).padStart(7)} médio · ${fmtX(m.max_outlier)} máx · ${m.videos} vídeos em ${m.channels} canais · ${m.trigger ?? "—"}`,
    );
    console.log(`    ${m.template}`);
    for (const e of m.examples) console.log(`      ${fmtX(e.o).padStart(7)}  ${cut(e.t, 90)}`);
  }
}

export async function similarCommand(db: Db, rest: string[], args: Args) {
  if (!rest.length) throw new Error("Uso: similar <canal...> [--limit 15] [--niche X] [--faceless]");
  const sourceIds = await resolveChannelIds(db, rest);
  const hits = await findSimilarChannels(db, sourceIds, {
    limit: numFlag(args, "limit", 15),
    nicheId: await nicheIdOf(db, args),
    facelessOnly: args.flags.has("faceless"),
  });
  if (!hits.length) {
    console.log("Nenhum canal parecido na base ainda (a base cresce com `discover`).");
    return;
  }
  const all = await listChannels(db, { sort: "outlier", limit: 1_000_000 });
  const byId = new Map<string, ChannelView>(all.map((c) => [c.channel_id, c]));
  console.log(`\nParecidos com ${rest.join(", ")}:\n`);
  printChannels(hits.map((h) => byId.get(h.id)).filter((c): c is ChannelView => c !== undefined));
  console.log("\n  semelhança · termos em comum");
  for (const h of hits) console.log(`  ${h.score.toFixed(2)}  ${cut(byId.get(h.id)?.title, 36).padEnd(36)} ${h.sharedTerms.join(", ")}`);
}
