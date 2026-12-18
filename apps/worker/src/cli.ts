import { openAsBlob, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { DEFAULT_RULES, isRuleKey, RULE_KEYS } from "@minerador/core";
import {requireConfiguredAi} from "./ai/context";
import {freeAiMode} from "./ai/openrouter";
import { createProductionClient } from "./ai/production";
import { huntDocumentaries } from "./jobs/documentary-hunt";
import { ytDlpSearch } from "./youtube/ytdlp-search";
import { aiCommand, classifyIds, facelessCommand, moldsCommand, reviewCommand, similarCommand } from "./cli/ai";
import { discoverCommand, nicheCommand, queryCommand } from "./cli/discovery";
import {
  fmtDateTime,
  fmtN,
  fmtX,
  numFlag,
  optNumFlag,
  parseArgs,
  printChannels,
  printVideos,
  signed,
  strFlag,
  type Args,
} from "./cli/util";
import { loadConfig } from "./config";
import { openDb, type Db } from "./db/client";
import { findNiche } from "./db/discovery-repo";
import { blockChannels } from "./db/blocked-channels";
import { migrate } from "./db/migrate";
import { listVideos } from "./db/panel-repo";
import {
  channelVideos,
  countChannels,
  findChannels,
  getRuleOverrides,
  getRules,
  listActiveChannelIds,
  listChannels,
  listDueChannels,
  resetRule,
  setRule,
  topVideos,
  type ListChannelsFilter,
} from "./db/repo";
import type { AiContext } from "./jobs/classify";
import type { DiscoverContext } from "./jobs/discover";
import { recalcAll } from "./jobs/recalc";
import { refreshChannels, type RefreshResult } from "./jobs/refresh";
import { startServer } from "./server";
import { YouTubeClient } from "./youtube/client";
import { QuotaManager } from "./youtube/quota";
import { processWatchQueue } from "./jobs/watch-searches";
import { getCoverageReport } from "./server/coverage";
import { assessStoredAudioMetadata } from "./jobs/metadata-assessments";
import { resolveChannelRefs } from "./youtube/resolve";
import { channelsForFaces, detectFaces, faceStatus } from "./jobs/faces";
import { runTranscripts, videosWithoutTranscript } from "./jobs/transcripts";
import { sweepYpp } from "./jobs/ypp";
import { refreshChannelLanguages } from "./jobs/languages";
import { refreshSimilarCounts } from "./jobs/similar";
import { embedThumbs, similarThumbs, thumbsToEmbed } from "./jobs/thumbs";

const HELP = `Minerador de canais

Uso: npm run worker -- <comando> [opções]

Base
  migrate                      Cria/atualiza as tabelas
  add <canal...>               Adiciona canais (UC…, @handle, URL de canal ou de vídeo) e já coleta
  import <arquivo>             Adiciona canais de um arquivo (1 por linha; # comenta)
  refresh [--all] [--limit N] [--full]
                               Atualiza os canais vencidos (fila de prioridade) ou todos (--all)
  recalc                       Recalcula métricas sem gastar cota (após mudar regras)

Consultas
  show <canal>                 Ficha do canal (ID, @handle ou parte do nome)
  top [--days 30] [--limit 20] [--min 2] [--shorts|--only-shorts] [--max-subs N] [--niche X] [--faceless]
                               Vídeos que mais passaram do normal do canal
  channels [--niche X|--no-niche] [--via search|similar|related] [--max-age 90] [--max-subs N]
           [--faceless] [--sort outlier|subs|age|added] [--limit 30]
  similar <canal...> [--limit 15] [--niche X] [--faceless]
                               Canais da base parecidos com um ou mais canais (sem custo)
  molds [--days 90] [--min-count 2] [--niche X]
                               Moldes de título que mais rendem
  stats | quota
  coverage [--sync-metadata]   Cobertura e fontes da base; sync usa somente dados já coletados
  watch-queue [--limit N]     Processa pesquisas acompanhadas persistidas
  produce thumb <id> <arquivo.png> <descrição>
  produce transcript <arquivo de áudio ou vídeo> <arquivo.txt>
  highlights [--saved|--folder N|--run N|latest] [--days 30] [--limit 12] [--sort vph|views]
                               Vídeos em alta dos canais salvos ou aprovados

Descoberta
  niche [add <nome> | set <canal> <nicho|->]
  query [add <termo> [--niche X] [--region BR] [--lang pt] [--duration any|short|medium|long] [--days 30]
         | on|off|rm|run <id>]
  discover run [--limit N]     Roda as buscas salvas vencidas
  discover search <termo> [mesmas opções do query add]
  discover filtered [termo] [--lang pt] [--region BR] [--max-age N] [--days N]
                    [--min-age N] [--min-subs N] [--max-subs N]
                    [--min-views N] [--min-videos N] [--evidence] [--include-uncertain] [--dry-run]
  discover similar [vídeo] [--top 3] [--min 5] [--days 30]
                               Busca pelo título de vídeos outlier da base
  discover related [--limit 50]
                               Canais destacados pelos canais da base
  discover pattern <documentary|animation> <pt|en> <tema> [--seed ID]
  discover lookalike [--rounds 5] [--seeds 3] [--searches 2] [--max-age 1825] [--min-views 20000]
                     [--days 365] [--min-videos 1] [--lang en] [--no-related]
                               "Achar parecidos" em rodadas, a partir dos canais que mais estouraram
  discover rescue [--limit 100] [--min-seen 30000] [--max-age 1095] [--max-subs 500000]
                  [--days 180] [--min-views 30000] [--min-videos 2] [--lang en] [--retry]
                               Reavalia canais já rejeitados (sem busca, ~2 unidades por canal)
  discover log [execução]      Histórico e decisões de cada candidato
  hunt [--max-searches N] [--no-classify] [--no-free-search] [--max-free-searches N]
                               Caça diária de documentários em 6 idiomas: busca até gastar a cota
                               do dia (com reserva), segue com buscas grátis pelo yt-dlp até a
                               reserva da cota geral, coleta e classifica os canais novos
  (todas aceitam --dry-run, --max-new N e --classify, que classifica com IA os canais novos)

IA (Claude; precisa de ANTHROPIC_API_KEY)
  ai classify [canal...] [--limit 50] [--force] [--minutes N]
  ai niches [--dry-run]   junta os nichos fora do catálogo nos nichos-mãe
                               Sem rosto, nicho, subnicho e formato de cada canal
  ai titles [--min 2] [--limit 200] [--niche X]
                               Extrai o molde dos títulos que estouraram
  ai audit [--niche X] [--limit 50]
                               Aponta rótulos faltando ou que não batem com o conteúdo do canal
  ai usage [--days 30]         Tokens e custo estimado
  review [--limit 20]          Classificações com pouca certeza para conferir
  faces [canal…] [--limit 200] [--force]
                               Sem rosto pelas capas e avatar (OpenCV local: sem IA, sem cota)
  transcripts [--days 3] [--limit 400]
                               Transcreve vídeos longos pela legenda do YouTube (yt-dlp, grátis)
  monetization [canal…]       Varredura: requisitos do Programa de Parcerias (inscritos, horas, Shorts) e RPM estimado
  channel-languages
      Recalcula o idioma de cada canal (os filtros de idioma do painel leem esse valor)
  similar-counts
      Reconta quantos canais da base são parecidos com cada um (as listas do painel leem esse número)
  thumbs [--limit 3000] [--min-views 100000]
                               Analisa as miniaturas dos vídeos de destaque (CLIP local, grátis)
  thumbs-similar <vídeo> [--min-views 1000000]
                               Vídeos de outros canais com miniatura parecida
  faceless <canal> sim|nao|auto
                               Corrige à mão (a IA não sobrescreve); auto devolve para a IA

Painel
  serve [--port 5177] [--host 127.0.0.1] [--scheduler]
                               Painel no navegador; --scheduler roda o ciclo automático
                               (refresh, buscas, classificação) a cada schedulerIntervalMinutes

Regras
  rules | rules set <chave> <valor> | rules reset <chave>
`;

function printRefresh(r: RefreshResult) {
  console.log(
    `Atualizados ${r.refreshed}/${r.requested} canais, ${r.videos} vídeos` +
      (r.playlistsSkipped ? ` (${r.playlistsSkipped} playlists reaproveitadas)` : "") +
      (r.gone.length ? `. Removidos do YouTube: ${r.gone.join(", ")}` : "."),
  );
  if (r.quotaExhausted) console.log(`⚠ Parado por cota: ${r.quotaMessage}. O resto fica para depois.`);
}

async function youtubeContext(db: Db, apiKey: string): Promise<DiscoverContext> {
  const rules = await getRules(db);
  const quota = new QuotaManager(db, rules);
  return { db, rules, quota, yt: new YouTubeClient({ apiKey, quota }), log: console.log };
}

async function addChannels(db: Db, apiKey: string, inputs: string[], via: string, args: Args) {
  const ctx = await youtubeContext(db, apiKey);
  const resolved = await resolveChannelRefs(ctx.yt, inputs);
  for (const r of resolved) {
    if (r.channelId) console.log(`✔ ${r.input} → ${r.channelId}${r.viaSearch ? " (via busca, confira)" : ""}`);
    else console.log(`✘ ${r.input}: ${r.error}`);
  }
  const ids = resolved.map((r) => r.channelId).filter((id): id is string => id !== null);
  if (!ids.length) return;
  printRefresh(await refreshChannels(ctx, ids, { discoveredVia: via, fullVideoList: args.flags.has("full") }));
}

async function showChannel(db: Db, q: string) {
  const [c, ...others] = await findChannels(db, q);
  if (!c) {
    console.log("Canal não está na base. Adicione com: npm run worker -- add <canal>");
    return;
  }
  console.log(`\n${c.title}  ${c.handle ?? ""}  (${c.channel_id})${c.status === "gone" ? "  [REMOVIDO]" : ""}`);
  console.log(`https://www.youtube.com/channel/${c.channel_id}`);
  console.log(
    `Inscritos ${c.subs_hidden ? "ocultos" : fmtN(c.subs)} · ${fmtN(c.total_views)} views · ${fmtN(c.video_count)} vídeos · país ${c.country ?? "—"}`,
  );
  console.log(`Nicho ${c.niche_name ?? "—"}${c.subniche ? ` › ${c.subniche}` : ""} · entrou por ${c.discovered_via ?? "—"}`);
  if (c.is_faceless !== null) {
    console.log(
      `${c.is_faceless ? "Sem rosto" : "Com rosto"} (${c.faceless_source === "manual" ? "correção manual" : `IA, ${Math.round((c.faceless_confidence ?? 0) * 100)}%`})` +
        `${c.presenter ? ` · ${c.presenter}` : ""}${c.content_format ? ` · ${c.content_format}` : ""}`,
    );
    if (c.ai_summary) console.log(c.ai_summary);
  } else if (c.ai_error) console.log(`Classificação falhou: ${c.ai_error}`);
  console.log(
    `Idade ${fmtN(c.age_days, " dias")} (${c.age_source === "first_video" ? "desde o 1º vídeo" : "desde a criação do canal"}) · ` +
      `posta a cada ${c.upload_interval_days?.toFixed(1).replace(".", ",") ?? "—"} dias · ${fmtN(c.uploads_last_30d)} vídeos em 30 dias`,
  );
  console.log(`Normal do canal: ${fmtN(c.median_views_long)} views (longos, ${c.baseline_sample_long} vídeos) · ${fmtN(c.median_views_short)} (Shorts)`);
  console.log(`Maior outlier em 30 dias: ${fmtX(c.max_outlier_30d)}`);
  console.log(
    `Crescimento: inscritos 7d ${signed(c.subs_growth_7d)} · 30d ${signed(c.subs_growth_30d)} | views 7d ${signed(c.views_growth_7d)} · 30d ${signed(c.views_growth_30d)}`,
  );
  console.log(`Atualizado em ${fmtDateTime(c.last_refreshed_at)} · próximo refresh a cada ${fmtN(c.refresh_interval_hours, " h")}`);
  console.log("\nVídeos que mais passaram do normal:");
  printVideos(await channelVideos(db, c.channel_id, "outlier", 10), false);
  console.log("\nMais recentes:");
  printVideos(await channelVideos(db, c.channel_id, "recent", 5), false);
  console.log("\n* views/hora média desde a publicação (ainda sem dois snapshots).");
  if (others.length) console.log(`\nOutros resultados: ${others.map((o) => `${o.title} (${o.handle ?? o.channel_id})`).join(" · ")}`);
}

async function nicheIdFlag(db: Db, args: Args): Promise<number | undefined> {
  const name = strFlag(args, "niche");
  if (!name) return undefined;
  const n = await findNiche(db, name);
  if (!n) throw new Error(`Nicho "${name}" não existe. Veja: npm run worker -- niche`);
  return n.id;
}

async function main(argv: string[]) {
  const args = parseArgs(argv);
  const [command, ...rest] = args.positional;
  if (!command || command === "help" || args.flags.has("help")) {
    console.log(HELP);
    return;
  }

  const config = loadConfig();
  if (command === "produce") {
    if(freeAiMode())throw new Error("O modo gratuito bloqueia geração paga de imagem e áudio. Use as referências, transcrições importadas e voz local.");
    const client = createProductionClient(process.env.OPENAI_API_KEY?.trim() ?? "");
    const [mode, input, output, ...brief] = rest;
    if (!input || !output) throw new Error("Use: produce thumb <id> <arquivo.png> <descrição> ou produce transcript <mídia> <arquivo.txt>.");
    if (mode === "thumb") {
      const { png } = await client.thumbnail(input, brief.join(" "));
      writeFileSync(output, Buffer.from(png, "base64"), { flag: "wx" });
    } else if (mode === "transcript") {
      const file = new File([await openAsBlob(input)], basename(input));
      const { text } = await client.transcribe(file);
      writeFileSync(output, text + "\n", { flag: "wx" });
    } else throw new Error("Modo de produção inválido: use thumb ou transcript.");
    console.log(`Salvo em ${output}`);
    return;
  }
  const db = await openDb(config);
  const ctxFactory = () => youtubeContext(db, config.youtubeApiKey);
  const aiFactory = async (): Promise<AiContext> => ({...(await requireConfiguredAi(db)),log:console.log});
  try {
    if (command !== "migrate") await migrate(db);
    switch (command) {
      case "migrate": {
        const applied = await migrate(db);
        console.log(applied.length ? `Aplicadas: ${applied.join(", ")}` : "Banco já está atualizado.");
        console.log(`Banco: ${db.kind === "pglite" ? `embutido em ${config.pgliteDir}` : "Postgres (DATABASE_URL)"}`);
        break;
      }
      case "block": {
        // Apaga de vez (vídeos inclusos) e impede que qualquer descoberta traga o canal de volta.
        const ids = rest.filter((id) => /^UC[\w-]{22}$/.test(id));
        if (!ids.length || ids.length !== rest.length) throw new Error("Informe IDs de canal (UC…). Ex.: npm run worker -- block UCxxxx --reason \"emissora\"");
        const r = await blockChannels(db, ids, strFlag(args, "reason") ?? "removido a pedido do usuário");
        for (const c of r.blocked) console.log(`  apagado e bloqueado: ${c.title ?? c.channelId} (${c.videos} vídeos)`);
        if (r.missing.length) console.log(`  já fora da base (só bloqueados): ${r.missing.join(", ")}`);
        console.log(`${r.blocked.length} canais e ${r.blocked.reduce((a, c) => a + c.videos, 0)} vídeos apagados.`);
        break;
      }
      case "add": {
        if (!rest.length) throw new Error("Informe pelo menos um canal. Ex.: npm run worker -- add @canal");
        await addChannels(db, config.youtubeApiKey, rest, "manual", args);
        break;
      }
      case "import": {
        const file = rest[0];
        if (!file) throw new Error("Informe o arquivo. Ex.: npm run worker -- import canais.txt");
        const inputs = readFileSync(file, "utf8")
          .split(/\r?\n/)
          .map((l) => l.split(/[,;\t]/)[0]!.trim())
          .filter((l) => l && !l.startsWith("#"));
        console.log(`${inputs.length} linhas lidas de ${file}`);
        await addChannels(db, config.youtubeApiKey, inputs, "import", args);
        break;
      }
      case "refresh": {
        const ctx = await ctxFactory();
        const limit = numFlag(args, "limit", 5_000);
        const ids = args.flags.has("all")
          ? await listActiveChannelIds(db, limit)
          : await listDueChannels(db, new Date(), ctx.rules.refreshIntervalHours, limit);
        if (!ids.length) {
          console.log("Nenhum canal vencido. Use --all para forçar.");
          break;
        }
        printRefresh(await refreshChannels(ctx, ids, { fullVideoList: args.flags.has("full") }));
        break;
      }
      case "faces": {
        const status = faceStatus();
        if (!status.ready) throw new Error("Detector indisponível: configure GARIMPO_FACE_PYTHON (Python com opencv-python) e coloque face_detection_yunet_2023mar.onnx em .data/faces.");
        console.log(`Detector: YuNet${status.recognition ? " + reconhecimento SFace (rosto recorrente)" : " (sem reconhecimento: só contagem de rostos)"}`);
        const ids = await channelsForFaces(db, { limit: numFlag(args, "limit", 200), force: args.flags.has("force"), ...(rest.length ? { ids: rest } : {}) });
        if (!ids.length) {
          console.log("Nenhum canal sem classificação de rosto. Use --force para refazer.");
          break;
        }
        const r = await detectFaces(db, ids, { log: console.log });
        console.log(`Pronto: ${r.analyzed} canais · ${r.faceless} sem rosto · ${r.withFace} com rosto · ${r.unknown} indeterminados · ${r.errors.length} erros`);
        for (const e of r.errors.slice(0, 5)) console.log(`  ${e.channelId}: ${e.error}`);
        break;
      }
      case "transcripts": {
        const videos = await videosWithoutTranscript(db, { days: numFlag(args, "days", 3), limit: numFlag(args, "limit", 400) });
        if (!videos.length) {
          console.log("Nenhum vídeo longo sem transcrição nesse período. Use --days 365 para o acervo antigo.");
          break;
        }
        console.log(`${videos.length} vídeos sem transcrição: buscando a legenda no YouTube…`);
        const r = await runTranscripts(db, videos, { log: console.log });
        console.log(`Pronto: ${r.saved} transcritos · ${r.noCaptions} sem legenda · ${r.errors.length} erros${r.stoppedEarly ? " · parou cedo (YouTube pediu calma)" : ""}`);
        for (const e of r.errors.slice(0, 5)) console.log(`  ${e.videoId}: ${e.error}`);
        break;
      }
      case "monetization": {
        const t0 = Date.now();
        const r = await sweepYpp(db, await getRules(db), new Date(), rest.length ? { ids: rest } : {});
        const count = (s: string) => r.filter(x => x.status === s).length;
        console.log(`${r.length} canais em ${Math.round((Date.now() - t0) / 1000)} s: ${count("monetized")} monetizados · ${count("eligible")} já cumprem · ${count("likely")} provavelmente cumprem · ${count("near")} perto · ${count("far")} longe · ${count("unknown")} sem dados`);
        for (const x of r.filter(x => x.earnings).sort((a, b) => b.earnings!.max - a.earnings!.max).slice(0, 5))
          console.log(`  ${x.channelId}: US$ ${x.earnings!.min}–${x.earnings!.max}/mês · RPM ${x.rpm.min}–${x.rpm.max} (${x.rpm.source}) · ${x.watchHours.mid} h/ano · ${x.status}`);
        break;
      }
      case "thumbs": {
        const ids = await thumbsToEmbed(db, { limit: numFlag(args, "limit", 3_000), minViews: numFlag(args, "min-views", 100_000) });
        if (!ids.length) {
          console.log("Todas as miniaturas de destaque já foram analisadas.");
          break;
        }
        console.log(`${ids.length} miniaturas para analisar com o CLIP…`);
        const r = await embedThumbs(db, ids, { log: console.log });
        console.log(`Pronto: ${r.embedded} miniaturas analisadas · ${r.errors} sem imagem`);
        break;
      }
      case "channel-languages": {
        const r = await refreshChannelLanguages(db);
        console.log(`Idioma conferido em ${fmtN(r.channels)} canais · ${fmtN(r.changed)} mudaram.`);
        break;
      }
      case "similar-counts": {
        const r = await refreshSimilarCounts(db, (await getRules(db)).similarMinScore, new Date());
        console.log(`Parecidos contados em ${fmtN(r.channels)} canais · ${fmtN(r.changed)} mudaram.`);
        break;
      }
      case "thumbs-similar": {
        const id = rest[0]?.match(/([A-Za-z0-9_-]{11})(?:[?&#].*)?$/)?.[1];
        if (!id) throw new Error("Informe o vídeo (ID ou link). Ex.: npm run worker -- thumbs-similar dQw4w9WgXcQ");
        const r = await similarThumbs(db, id, { minViews: numFlag(args, "min-views", 0), limit: numFlag(args, "limit", 12) });
        if (r.note) console.log(r.note);
        console.log(`Referência: ${r.reference?.title ?? id} · ${r.indexed} miniaturas no índice`);
        for (const x of r.items) console.log(`  ${(x.similarity * 100).toFixed(0)}% · ${x.video.views ?? "?"} views · ${x.video.channelTitle} · ${x.video.title} (https://youtu.be/${x.video.videoId})`);
        break;
      }
      case "recalc": {
        const rules = await getRules(db);
        const n = await recalcAll(db, rules, new Date(), (done, total) => {
          if (done % 100 === 0 || done === total) console.log(`  ${done}/${total}`);
        });
        console.log(`Métricas recalculadas para ${n} canais.`);
        break;
      }
      case "show": {
        const q = rest.join(" ");
        if (!q) throw new Error("Informe o canal. Ex.: npm run worker -- show @canal");
        await showChannel(db, q);
        break;
      }
      case "highlights": {
        const sort = strFlag(args, "sort") ?? "vph";
        if (sort !== "vph" && sort !== "views") throw new Error("--sort deve ser vph | views");
        const folderId = optNumFlag(args, "folder");
        const run = strFlag(args, "run") === "latest" ? "latest" : optNumFlag(args, "run");
        const { items } = await listVideos(db, {
          saved: args.flags.has("saved") || (folderId === undefined && run === undefined),
          folderId, run, sort, shorts: "include", offset: 0,
          days: Math.min(3650, Math.floor(numFlag(args, "days", 30))),
          limit: Math.min(500, Math.floor(numFlag(args, "limit", 12))),
        }, new Date());
        if (!items.length) console.log("Nenhum vídeo no período para os canais selecionados.");
        for (const v of items) {
          console.log(`${v.title} · ${v.channelTitle} · ${fmtN(v.views, " views")} · ${fmtN(v.vph ?? v.vphLifetime, " views/h")}${v.vph === null && v.vphLifetime !== null ? " (média)" : ""}`);
          console.log(`  https://youtu.be/${v.videoId} · ${v.thumbUrl ?? ""}`);
        }
        break;
      }
      case "top": {
        const days = numFlag(args, "days", 30);
        const videos = await topVideos(db, {
          since: new Date(Date.now() - days * 86_400_000),
          limit: numFlag(args, "limit", 20),
          minOutlier: numFlag(args, "min", 2),
          shorts: args.flags.has("only-shorts") ? "only" : args.flags.has("shorts") ? "include" : "exclude",
          maxSubs: optNumFlag(args, "max-subs"),
          nicheId: await nicheIdFlag(db, args),
          facelessOnly: args.flags.has("faceless"),
        });
        console.log(`\nVídeos dos últimos ${days} dias que mais passaram do normal do canal:\n`);
        if (!videos.length) console.log("  Nada ainda. Adicione canais com `add` ou `discover` e rode `refresh`.");
        printVideos(videos, true);
        console.log("\n* views/hora média desde a publicação (ainda sem dois snapshots).");
        break;
      }
      case "channels": {
        const sort = (strFlag(args, "sort") ?? "outlier") as ListChannelsFilter["sort"];
        if (!["outlier", "subs", "age", "added"].includes(sort)) throw new Error("--sort deve ser outlier | subs | age | added");
        const list = await listChannels(db, {
          nicheId: await nicheIdFlag(db, args),
          noNiche: args.flags.has("no-niche"),
          via: strFlag(args, "via"),
          maxAgeDays: optNumFlag(args, "max-age"),
          maxSubs: optNumFlag(args, "max-subs"),
          facelessOnly: args.flags.has("faceless"),
          sort,
          limit: numFlag(args, "limit", 30),
        });
        if (!list.length) console.log("Nenhum canal com esses filtros.");
        else printChannels(list);
        break;
      }
      case "niche":
        await nicheCommand(db, rest);
        break;
      case "query":
        await queryCommand(db, ctxFactory, rest, args);
        break;
      case "discover":
        await discoverCommand(db, ctxFactory, rest, args, (ids) => classifyIds(aiFactory, ids));
        break;
      case "ai":
        await aiCommand(db, aiFactory, rest, args);
        break;
      case "hunt": {
        const ctx = { ...(await ctxFactory()), log: (m: string) => console.log(m) };
        const result = await huntDocumentaries(ctx, {
          maxSearches: args.flags.has("max-searches") ? numFlag(args, "max-searches", 0) : undefined,
          classify: !args.flags.has("no-classify"),
          freeSearch: args.flags.has("no-free-search") ? undefined : ytDlpSearch(),
          maxFreeSearches: args.flags.has("max-free-searches") ? numFlag(args, "max-free-searches", 0) : undefined,
          aiFactory: () => aiFactory().catch((error: Error) => { console.log(`IA indisponível: ${error.message}`); return null; }),
        });
        console.log(`Resumo: ${result.searches} buscas pela API, ${result.freeSearches} grátis, ${result.added.length} canais novos, ${result.classified} classificados (${result.stoppedBy}).`);
        break;
      }
      case "serve":
        await startServer(db, config, {
          port: numFlag(args, "port", 5177),
          host: strFlag(args, "host") ?? "127.0.0.1",
          scheduler: args.flags.has("scheduler"),
        });
        break;
      case "faceless":
        await facelessCommand(db, rest);
        break;
      case "review":
        await reviewCommand(db, args);
        break;
      case "molds":
        await moldsCommand(db, args);
        break;
      case "similar":
        await similarCommand(db, rest, args);
        break;
      case "quota": {
        const rules = await getRules(db);
        const s = await new QuotaManager(db, rules).status();
        console.log(`Dia da cota (Pacífico): ${s.day}\nConsultas gerais: ${fmtN(s.used)}/${fmtN(s.limit)} · reserva ${fmtN(s.reserve)} · disponíveis ${fmtN(s.available)}\nBuscas: ${fmtN(s.search.used)}/${fmtN(s.search.limit)} · reserva ${fmtN(s.search.reserve)} · disponíveis ${fmtN(s.search.available)}\nEstimativa do Garimpo; limites ajustáveis às cotas reais do Cloud Console.${s.legacyAccounting?"\nSaldo inicial conservador: consumo legado misto preservado.":""}`);
        break;
      }
      case "coverage": {
        if(args.flags.has("sync-metadata")) console.log(JSON.stringify(await assessStoredAudioMetadata(db),null,2));
        console.log(JSON.stringify(await getCoverageReport(db,()=>new Date()),null,2));
        break;
      }
      case "watch-queue": {
        console.log(JSON.stringify(await processWatchQueue(db,()=>new Date(),async()=>config.youtubeApiKey?youtubeContext(db,config.youtubeApiKey):null,{maxJobs:numFlag(args,"limit",10),maxRuntimeMs:90000}),null,2));
        break;
      }
      case "stats": {
        const c = await countChannels(db);
        console.log(`Canais ativos: ${fmtN(c.active)} · removidos: ${fmtN(c.gone)} · vídeos: ${fmtN(c.videos)}`);
        break;
      }
      case "rules": {
        const [sub, key, value] = rest;
        if (sub === "set" || sub === "reset") {
          if (!key || !isRuleKey(key)) throw new Error(`Regra desconhecida: ${key ?? ""}. Opções: ${RULE_KEYS.join(", ")}`);
          if (sub === "set") {
            if (value === undefined) throw new Error("Informe o valor.");
            console.log(`${key} = ${await setRule(db, key, value)}`);
          } else {
            await resetRule(db, key);
            console.log(`${key} voltou ao padrão (${DEFAULT_RULES[key]})`);
          }
          console.log("Rode `recalc` para aplicar às métricas já calculadas.");
          break;
        }
        const overrides = await getRuleOverrides(db);
        const rules = await getRules(db);
        for (const k of RULE_KEYS) console.log(`  ${k.padEnd(30)} ${String(rules[k]).padStart(8)}${k in overrides ? "  (alterada)" : ""}`);
        break;
      }
      default:
        console.log(`Comando desconhecido: ${command}\n`);
        console.log(HELP);
        process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(`Erro: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
