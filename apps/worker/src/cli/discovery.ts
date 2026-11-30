import { DAY_MS, CHANNEL_SEARCH_DEFAULTS } from "@minerador/core";
import { discoverPattern } from "../jobs/discover-pattern";
import type { Db } from "../db/client";
import {
  addQuery,
  findNiche,
  getQuery,
  getVideoForSimilar,
  listNiches,
  listQueries,
  listRuns,
  removeQuery,
  runCandidates,
  setChannelNiche,
  setQueryEnabled,
  upsertNiche,
  videosForSimilar,
  type VideoDuration,
} from "../db/discovery-repo";
import { findChannels } from "../db/repo";
import {
  discoverBySearch,
  discoverFiltered,
  parseChannelSearch,
  discoverRelated,
  discoverRescue,
  discoverSimilar,
  runQueries,
  type DiscoverContext,
  type DiscoverOptions,
  type DiscoverResult,
} from "../jobs/discover";
import { expandLookalike, LOOKALIKE_MAX_SEARCHES, LOOKALIKE_MAX_SEEDS, parseLookalikeExpand, suggestQueries } from "../jobs/lookalike";
import { parseChannelRef } from "../youtube/resolve";
import { cut, fmtDate, fmtDateTime, fmtN, numFlag, strFlag, type Args } from "./util";

const DURATIONS: VideoDuration[] = ["any", "short", "medium", "long"];

function durationFlag(args: Args): VideoDuration {
  const v = strFlag(args, "duration") ?? "any";
  if (!(DURATIONS as string[]).includes(v)) throw new Error(`--duration deve ser ${DURATIONS.join(" | ")}`);
  return v as VideoDuration;
}

async function nicheFlag(db: Db, args: Args, create: boolean): Promise<{ id: number; name: string } | null> {
  const name = strFlag(args, "niche");
  if (!name) return null;
  if (create) return { id: await upsertNiche(db, name), name };
  const n = await findNiche(db, name);
  if (!n) throw new Error(`Nicho "${name}" não existe. Crie com: npm run worker -- niche add "${name}"`);
  return n;
}

function discoverOpts(args: Args): DiscoverOptions {
  return {
    dryRun: args.flags.has("dry-run"),
    maxNew: args.flags.has("max-new") ? numFlag(args, "max-new", 0) : undefined,
  };
}

async function printOne(db: Db, r: DiscoverResult) {
  const label = { search: "Busca", similar: "Similares", related: "Relacionados" }[r.kind];
  console.log(
    `${label} "${cut(r.source, 60)}": ${r.videosSeen ? `${r.videosSeen} vídeos, ` : ""}${r.channelsSeen} canais → ` +
      `${r.added.length} novos, ${r.known} já na base, ${r.rejected} rejeitados` +
      (r.skipped ? `, ${r.skipped} aprovados não adicionados` : "") +
      ` · ${fmtN(r.unitsUsed)} unidades gerais · ${fmtN(r.searchCallsUsed)} buscas · execução #${r.runId}`,
  );
  const cands = (await runCandidates(db, r.runId)).filter((c) => c.decision === "added" || c.decision === "skipped").slice(0, 10);
  for (const c of cands) {
    console.log(
      `   ${c.decision === "added" ? "+" : "○"} ${cut(c.channel_title, 36).padEnd(36)} ${fmtN(c.channel_subs).padStart(9)} insc. · ` +
        `${fmtN(c.video_views)} views em "${cut(c.video_title, 50)}"${c.decision === "skipped" ? ` (${c.reason})` : ""}`,
    );
  }
  if (r.quotaExhausted) console.log(`⚠ Parado por cota: ${r.quotaMessage}`);
}

export async function nicheCommand(db: Db, rest: string[]) {
  const [sub, ...params] = rest;
  if (sub === "add") {
    const name = params.join(" ").trim();
    if (!name) throw new Error('Informe o nome. Ex.: niche add "Histórias de terror"');
    console.log(`Nicho #${await upsertNiche(db, name)} "${name}"`);
    return;
  }
  if (sub === "set") {
    const [channelRef, ...nameParts] = params;
    const name = nameParts.join(" ").trim();
    if (!channelRef || !name) throw new Error('Uso: niche set <canal> <nicho>   (use "-" para tirar o nicho)');
    const [ch] = await findChannels(db, channelRef, 1);
    if (!ch) throw new Error(`Canal "${channelRef}" não está na base.`);
    if (name === "-") {
      await setChannelNiche(db, ch.channel_id, null);
      console.log(`${ch.title}: sem nicho`);
      return;
    }
    const id = await upsertNiche(db, name);
    await setChannelNiche(db, ch.channel_id, id);
    console.log(`${ch.title} → ${name}`);
    return;
  }
  const niches = await listNiches(db);
  if (!niches.length) console.log('Nenhum nicho. Crie com: npm run worker -- niche add "Nome"');
  for (const n of niches) console.log(`  #${String(n.id).padEnd(4)} ${n.name.padEnd(30)} ${fmtN(n.channels)} canais · ${n.queries} buscas`);
}

export async function queryCommand(db: Db, ctxFactory: () => Promise<DiscoverContext>, rest: string[], args: Args) {
  const [sub, ...params] = rest;
  switch (sub) {
    case "add": {
      const text = params.join(" ").trim();
      if (!text) throw new Error('Informe o termo. Ex.: query add "história de terror real" --niche Terror --lang pt');
      const niche = await nicheFlag(db, args, true);
      const id = await addQuery(db, {
        query: text,
        nicheId: niche?.id,
        regionCode: strFlag(args, "region"),
        language: strFlag(args, "lang"),
        videoDuration: durationFlag(args),
        publishedWithinDays: args.flags.has("days") ? numFlag(args, "days", 30) : null,
      });
      console.log(`Busca #${id} salva: "${text}"${niche ? ` [${niche.name}]` : ""}. Rode: npm run worker -- discover run`);
      return;
    }
    case "on":
    case "off":
    case "rm":
    case "run": {
      const id = Number(params[0]);
      if (!Number.isInteger(id)) throw new Error(`Uso: query ${sub} <id>`);
      if (sub === "rm") {
        console.log((await removeQuery(db, id)) ? `Busca #${id} removida.` : `Busca #${id} não existe.`);
      } else if (sub === "run") {
        const q = await getQuery(db, id);
        if (!q) throw new Error(`Busca #${id} não existe.`);
        const ctx = await ctxFactory();
        for (const r of await runQueries(ctx, { ...discoverOpts(args), queries: [q] })) await printOne(db, r);
      } else {
        const ok = await setQueryEnabled(db, id, sub === "on");
        console.log(ok ? `Busca #${id} ${sub === "on" ? "ligada" : "desligada"}.` : `Busca #${id} não existe.`);
      }
      return;
    }
    default: {
      const queries = await listQueries(db);
      if (!queries.length) console.log('Nenhuma busca salva. Ex.: npm run worker -- query add "lendas urbanas" --niche Terror --lang pt');
      for (const q of queries) {
        const opts = [q.region_code, q.language, q.video_duration !== "any" ? q.video_duration : null, q.published_within_days ? `${q.published_within_days}d` : null]
          .filter(Boolean)
          .join(" ");
        console.log(
          `  #${String(q.id).padEnd(4)} ${q.enabled ? "●" : "○"} ${cut(`"${q.query}"`, 40).padEnd(40)} ${cut(q.niche_name ?? "—", 18).padEnd(18)} ${opts.padEnd(14)}` +
            ` ${q.runs}× · ${q.channels_added} canais · última ${fmtDate(q.last_run_at)}`,
        );
      }
    }
  }
}

export async function discoverCommand(
  db: Db,
  ctxFactory: () => Promise<DiscoverContext>,
  rest: string[],
  args: Args,
  /** Chamado com os canais adicionados quando `--classify` é usado. */
  onAdded?: (ids: string[]) => Promise<void>,
) {
  const added: string[] = [];
  const track = (r: DiscoverResult) => (added.push(...r.added), r);
  await discoverSub(db, ctxFactory, rest, args, track);
  if (args.flags.has("classify") && onAdded) await onAdded(added);
}

async function discoverSub(
  db: Db,
  ctxFactory: () => Promise<DiscoverContext>,
  rest: string[],
  args: Args,
  track: (r: DiscoverResult) => DiscoverResult,
) {
  const [sub, ...params] = rest;
  const opts = discoverOpts(args);
  if (opts.dryRun) console.log("Simulação: nada será adicionado (a cota é gasta normalmente).");
  const printResult = async (db: Db, r: DiscoverResult) => printOne(db, track(r));

  switch (sub) {
    case "pattern": {
      const [pattern, language, ...words] = params;
      const topic = words.join(" ").trim();
      if ((pattern !== "documentary" && pattern !== "animation") || (language !== "pt" && language !== "en") || !topic || topic.length > 145) {
        throw new Error("Uso: discover pattern <documentary|animation> <pt|en> <tema> [--seed ID]");
      }
      const seedId = strFlag(args, "seed");
      if (seedId && !/^UC[\w-]{22}$/.test(seedId)) throw new Error("--seed deve ser um ID de canal do YouTube.");
      console.log(JSON.stringify(await discoverPattern(await ctxFactory(), { pattern, language, topic, seedId }), null, 2));
      return;
    }
    case "filtered":
    case "english": {
      const filters = parseChannelSearch({
        query: params.join(" "),
        language: strFlag(args, "lang") ?? (sub === "english" ? "en" : ""),
        region: strFlag(args, "region") ?? (sub === "english" ? "US" : ""),
        minAgeDays: numFlag(args, "min-age", CHANNEL_SEARCH_DEFAULTS.minAgeDays),
        maxAgeDays: numFlag(args, "max-age", CHANNEL_SEARCH_DEFAULTS.maxAgeDays),
        minSubs: args.flags.has("min-subs") ? numFlag(args, "min-subs", 0) : null,
        maxSubs: args.flags.has("max-subs") ? numFlag(args, "max-subs", 0) : null,
        days: numFlag(args, "days", CHANNEL_SEARCH_DEFAULTS.days),
        minViews: numFlag(args, "min-views", CHANNEL_SEARCH_DEFAULTS.minViews),
        minVideos: numFlag(args, "min-videos", CHANNEL_SEARCH_DEFAULTS.minVideos),
        requireEvidence: args.flags.has("evidence"),
        includeUncertainLanguage: args.flags.has("include-uncertain"),
      });
      await printResult(db, await discoverFiltered(await ctxFactory(), filters, opts));
      return;
    }
    case "lookalike": {
      // Rodadas de "Achar parecidos" a partir dos canais da base que mais estouraram recentemente.
      const rounds = numFlag(args, "rounds", 5);
      const perRound = Math.min(LOOKALIKE_MAX_SEARCHES, numFlag(args, "searches", 2));
      const seedsPerRound = Math.min(LOOKALIKE_MAX_SEEDS, numFlag(args, "seeds", 3));
      const ctx = { ...(await ctxFactory()), log: (m: string) => console.log(m) };
      const { rows: seeds } = await db.query<{ channel_id: string }>(
        `select c.channel_id from channels c join videos v using (channel_id)
         where c.status = 'active' and not v.is_short and v.published_at > now() - interval '365 days'
         group by c.channel_id order by max(v.outlier) desc nulls last limit $1`,
        [rounds * seedsPerRound * 2],
      );
      const { rows: ran } = await db.query<{ source: string }>("select source from discovery_runs where source like 'Parecidos · %'");
      const done = new Set(ran.map((r) => r.source.slice("Parecidos · ".length)));
      let added = 0;
      let units = 0;
      let round = 0;
      for (let i = 0; i < seeds.length && round < rounds; i += seedsPerRound) {
        const ids = seeds.slice(i, i + seedsPerRound).map((s) => s.channel_id);
        const queries = (await suggestQueries(db, ids, perRound * 3)).map((q) => q.query).filter((q) => q && !done.has(q)).slice(0, perRound);
        if (!queries.length) continue;
        queries.forEach((q) => done.add(q));
        round++;
        console.log(`
Rodada ${round}/${rounds}: ${queries.map((q) => `"${q}"`).join(", ")}`);
        const r = await expandLookalike(ctx, parseLookalikeExpand({
          ids,
          queries,
          related: !args.flags.has("no-related"),
          language: strFlag(args, "lang") ?? "",
          maxAgeDays: numFlag(args, "max-age", 1825),
          minViews: numFlag(args, "min-views", 20_000),
          days: numFlag(args, "days", 365),
          minVideos: numFlag(args, "min-videos", 1),
        }));
        added += r.added.length;
        units += r.unitsUsed;
        for (const id of r.added) track({ added: [id] } as DiscoverResult);
        console.log(`  ${r.added.length} canais novos · ${r.rejected} rejeitados · ${fmtN(r.unitsUsed)} unidades`);
        if (r.quotaExhausted) {
          console.log(r.quotaMessage ?? "Cota esgotada.");
          break;
        }
      }
      console.log(`
Parecidos: ${added} canais novos em ${round} rodadas · ${fmtN(units)} unidades`);
      return;
    }
    case "rescue": {
      // A repescagem não busca no YouTube: o termo é só obrigatório no parser da busca filtrada.
      const lang = strFlag(args, "lang") ?? "";
      const filters = { ...parseChannelSearch({
        query: lang ? "" : "repescagem",
        language: lang,
        minAgeDays: numFlag(args, "min-age", 0),
        maxAgeDays: numFlag(args, "max-age", 1095),
        days: numFlag(args, "days", 180),
        minViews: numFlag(args, "min-views", 30_000),
        minVideos: numFlag(args, "min-videos", 2),
        includeUncertainLanguage: true,
      }), query: "" };
      const ctx = await ctxFactory();
      const results = await discoverRescue({ ...ctx, log: (m) => console.log(m) }, filters, {
        ...opts,
        limit: numFlag(args, "limit", 100),
        minSeenViews: numFlag(args, "min-seen", 30_000),
        retry: args.flags.has("retry"),
        maxSeenSubs: args.flags.has("no-max-subs") ? null : numFlag(args, "max-subs", 500_000),
      });
      for (const r of results) await printResult(db, r);
      const total = results.reduce((a, r) => a + r.added.length, 0);
      const units = results.reduce((a, r) => a + r.unitsUsed, 0);
      console.log(`
Repescagem: ${total} canais novos · ${fmtN(units)} unidades`);
      return;
    }
    case "run": {
      const ctx = await ctxFactory();
      const results = await runQueries(ctx, { ...opts, limit: args.flags.has("limit") ? numFlag(args, "limit", 10) : undefined });
      if (!results.length) console.log("Nenhuma busca vencida. Veja `query list` ou use `query run <id>`.");
      for (const r of results) await printResult(db, r);
      if (results.length) {
        const total = results.reduce((a, r) => a + r.added.length, 0);
        const units = results.reduce((a, r) => a + r.unitsUsed, 0);
        const searches = results.reduce((a, r) => a + r.searchCallsUsed, 0);
        console.log(`\nTotal: ${total} canais novos · ${fmtN(units)} unidades gerais · ${fmtN(searches)} buscas`);
      }
      return;
    }
    case "search": {
      const text = params.join(" ").trim();
      if (!text) throw new Error('Informe o termo. Ex.: discover search "mistérios do oceano" --lang pt');
      const ctx = await ctxFactory();
      const niche = await nicheFlag(db, args, true);
      const days = numFlag(args, "days", ctx.rules.discoverWindowDays);
      const r = await discoverBySearch(
        ctx,
        {
          kind: "search",
          source: text,
          nicheId: niche?.id,
          params: {
            q: text,
            publishedAfter: new Date(Date.now() - days * DAY_MS),
            regionCode: strFlag(args, "region"),
            relevanceLanguage: strFlag(args, "lang"),
            videoDuration: durationFlag(args),
            pages: ctx.rules.discoverPagesPerQuery,
          },
        },
        opts,
      );
      await printResult(db, r);
      return;
    }
    case "similar": {
      const ctx = await ctxFactory();
      let sources;
      if (params[0]) {
        const ref = parseChannelRef(params[0]);
        const videoId = ref?.kind === "video" ? ref.videoId : /^[\w-]{11}$/.test(params[0]) ? params[0] : null;
        if (!videoId) throw new Error("Informe um link ou ID de vídeo (11 caracteres).");
        const src = await getVideoForSimilar(db, videoId);
        if (!src) throw new Error("Vídeo não está na base. Adicione o canal dele com `add <link do vídeo>`.");
        sources = [src];
      } else {
        sources = await videosForSimilar(
          db,
          new Date(Date.now() - numFlag(args, "days", 30) * DAY_MS),
          numFlag(args, "min", 5),
          numFlag(args, "top", 3),
        );
        if (!sources.length) {
          console.log("Nenhum vídeo outlier novo para usar (ajuste --min / --days).");
          return;
        }
      }
      for (const r of await discoverSimilar(ctx, sources, opts)) await printResult(db, r);
      return;
    }
    case "related": {
      const ctx = await ctxFactory();
      await printResult(db, await discoverRelated(ctx, numFlag(args, "limit", 50), opts));
      return;
    }
    case "log": {
      const runId = params[0] ? Number(params[0]) : null;
      if (runId !== null) {
        const cands = await runCandidates(db, runId);
        if (!cands.length) console.log(`Execução #${runId} sem candidatos.`);
        for (const c of cands) {
          const mark = { added: "+", skipped: "○", known: "=", rejected: "✘" }[c.decision];
          console.log(
            `  ${mark} ${cut(c.channel_title ?? c.channel_id, 36).padEnd(36)} ${fmtN(c.channel_subs).padStart(9)} insc.  ` +
              `${fmtN(c.video_views).padStart(10)} views  ${c.reason ?? ""}`,
          );
        }
        return;
      }
      const runs = await listRuns(db, numFlag(args, "limit", 15));
      if (!runs.length) console.log("Nenhuma descoberta executada ainda.");
      for (const r of runs) {
        console.log(
          `  #${String(r.id).padEnd(5)} ${fmtDateTime(r.started_at).padEnd(20)} ${r.kind.padEnd(8)} ${cut(r.source, 40).padEnd(40)}` +
            ` ${fmtN(r.channels_seen).padStart(4)} canais → ${fmtN(r.channels_added)} novos · ${fmtN(r.units_used)} ${r.search_calls_used == null ? "un. (modelo antigo)" : `un. gerais · ${fmtN(r.search_calls_used)} buscas`}${r.dry_run ? " (simulação)" : ""}${r.error ? " ⚠" : ""}`,
        );
      }
      return;
    }
    default:
      throw new Error("Uso: discover run | search <termo> | similar [vídeo] | related | log [id]");
  }
}
