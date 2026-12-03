import { DEFAULT_RULES, type Rules } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { addQuery, dueQueries, getQuery, runCandidates, upsertNiche, videosForSimilar } from "../src/db/discovery-repo";
import { migrate } from "../src/db/migrate";
import { listDueChannels } from "../src/db/repo";
import { discoverFiltered, discoverRelated, discoverRescue, rescueCandidates, discoverSimilar, parseChannelSearch, runQueries, type DiscoverContext } from "../src/jobs/discover";
import { loadChannelSignals } from "../src/jobs/channel-signals";
import { refreshChannels } from "../src/jobs/refresh";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel, type FakeState, type FakeVideo } from "./fake-youtube";

const H = 3_600_000;
const D = 86_400_000;
const T0 = new Date("2026-11-10T12:00:00Z");
const iso = (ms: number) => new Date(T0.getTime() - ms).toISOString();
const id = (c: string) => "UC" + c.repeat(22);

let seq = 0;
const vid = (title: string, daysAgo: number, views: number, duration = "PT12M"): FakeVideo => ({
  id: `v${String(++seq).padStart(10, "0")}`,
  title,
  publishedAt: iso(daysAgo * D),
  duration,
  views,
});
const filler = () => [vid("Outro vídeo qualquer um", 20, 1000), vid("Outro vídeo qualquer dois", 15, 1100), vid("Outro vídeo qualquer três", 10, 900)];

const ch = (key: string, subs: number, ageDays: number, videos: FakeVideo[]): FakeChannel => ({
  id: id(key),
  title: `Canal ${key.toUpperCase()}`,
  handle: `@canal${key}`,
  subs,
  views: subs * 50,
  createdAt: iso(ageDays * D),
  videos,
});

function world(): FakeState {
  return {
    channels: [
      ch("k", 8_000, 400, [...filler(), vid("Mistério da floresta antiga", 5, 30_000)]),
      ch("a", 2_000, 60, [...filler(), vid("Mistério da floresta sombria", 5, 80_000)]),
      ch("b", 5_000, 100, [...filler(), vid("O mistério da floresta proibida", 6, 50_000)]),
      ch("g", 2_000_000, 300, [vid("Mistério da floresta gigante", 4, 5_000_000)]),
      ch("o", 3_000, 3_000, [vid("Mistério na floresta velha", 4, 80_000)]),
      ch("l", 100, 60, [vid("Mistério floresta pequeno", 4, 500)]),
      ch("r", 90_000, 60, [vid("Mistério floresta razão", 4, 100_000)]),
      ch("s", 1_000, 60, [vid("Mistério floresta #shorts", 4, 200_000, "PT40S")]),
      ch("x", 1_000, 60, [vid("Mistério floresta antigo demais", 50, 100_000)]),
      ch("z", 500, 30, [...filler(), vid("Receitas fáceis", 3, 100)]),
    ],
    sections: { [id("k")]: [id("z"), id("k")] },
  };
}

describe("descoberta (integração)", () => {
  let db: Db;
  let state: FakeState;
  let fake: ReturnType<typeof fakeYouTube>;
  let now: Date;

  const context = async (rules: Rules = { ...DEFAULT_RULES }): Promise<DiscoverContext> => {
    const quota = new QuotaManager(db, rules, () => now);
    const yt = new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined });
    return { db, yt, quota, rules, clock: () => now };
  };
  const channel = async (key: string) =>
    (await db.query<Record<string, unknown>>("select * from channels where channel_id = $1", [id(key)])).rows[0];

  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    state = world();
    fake = fakeYouTube(state);
    now = T0;
    // Canal "k" já estava na base, sem nicho.
    await refreshChannels(await context(), [id("k")]);
  });
  afterEach(async () => db.close());

  const saveQuery = async () => {
    const niche = await upsertNiche(db, "Terror");
    return { niche, queryId: await addQuery(db, { query: "mistério floresta", nicheId: niche, language: "pt" }) };
  };

  it.each([
    ["en-US", "en-GB", "Search topic", "US", "en"],
    ["pt-BR", "pt-PT", "Lendas urbanas", "BR", "pt"],
    ["ru-RU", "ru", "История городов", "", "ru"],
    ["de-DE", "de-AT", "Deutsche Stadtgeschichte", "DE", "de"],
  ])("busca %s usa palavras-chave, período, vários uploads e evidência", async (requested, variant, query, region, language) => {
    const sample = (audio: string, daysAgo = 5): FakeVideo[] => [
      { ...vid(query, 4, 45_000), audioLanguage: requested },
      { ...vid("Outro título", daysAgo, 22_000), audioLanguage: audio },
    ];
    const matching = sample(variant);
    matching[1] = { ...matching[1]!, paidPlacement: true };
    state.channels.push(
      ch("e", 3000, 40, matching),
      ch("m", 3000, 40, sample("ja")),
      ch("p", 3000, 40, sample(variant)),
      ch("t", 3000, 40, sample(variant, 9)),
      ch("i", 3000, 40, [{ ...vid(query, 2, 60_000), audioLanguage: requested }]),
    );
    const filters = parseChannelSearch({ query, language: requested, region, days: 7, requireEvidence: true });
    const result = await discoverFiltered(await context(), filters);
    expect(result.added).toEqual([id("e")]);
    const rows = new Map((await runCandidates(db, result.runId)).map((row) => [row.channel_id, row]));
    expect(rows.get(id("e"))?.reason).toContain("2 vídeos com áudio em");
    expect(rows.get(id("m"))?.reason).toBe("idioma incerto");
    expect(rows.get(id("i"))?.reason).toBe("idioma incerto");
    expect(rows.get(id("p"))?.reason).toBe("sem evidência pública na amostra");
    expect(rows.get(id("t"))?.reason).toContain("1 de 2");
    expect(await loadChannelSignals(db, id("e"), T0)).toMatchObject({
      language,
      audioCounts: { [language]: 2 },
      evidence: [{ kind: "paid-placement", videoId: matching[1]!.id }],
    });
    const repeat = await discoverFiltered(await context(), filters);
    expect(repeat).toMatchObject({ added: [], known: 1 });
  });

  it("busca cada termo separado por | e usa a ordem por data quando a idade do canal é limitada", async () => {
    state.channels.push(ch("q", 3000, 30, [vid("car review novo", 2, 40_000)]), ch("w", 3000, 30, [vid("motorcycle review novo", 2, 40_000)]));
    const before = fake.calls.search ?? 0;
    const result = await discoverFiltered(await context(), parseChannelSearch({ query: "car review | motorcycle review", maxAgeDays: 90, minVideos: 1 }));
    expect(new Set(result.added)).toEqual(new Set([id("q"), id("w")]));
    expect((fake.calls.search ?? 0) - before).toBe(2);
    const searches = fake.urls.filter((u) => u.includes("/search?")).slice(-2).map((u) => new URL(u).searchParams);
    expect(searches.map((p) => p.get("q"))).toEqual(["car review", "motorcycle review"]);
    expect(searches.every((p) => p.get("order") === "date")).toBe(true);
    await discoverFiltered(await context(), parseChannelSearch({ query: "car review", maxAgeDays: 3650, minVideos: 1 }), { dryRun: true });
    expect(new URL(fake.urls.filter((u) => u.includes("/search?")).at(-1)!).searchParams.get("order")).toBe("relevance");
  });

  it("canal bloqueado não volta e emissora é recusada em toda busca filtrada", async () => {
    state.channels.push(ch("x", 3000, 30, [vid("tema bloqueio teste", 2, 40_000)]), { ...ch("y", 3000, 30, [vid("tema bloqueio teste dois", 2, 40_000)]), title: "CNN Brasil" });
    await db.query("insert into blocked_channels (channel_id, title, reason) values ($1, 'Canal X', 'teste')", [id("x")]);
    const result = await discoverFiltered(await context(), parseChannelSearch({ query: "tema bloqueio teste", minVideos: 1 }));
    expect(result.added).toEqual([]);
    const rows = new Map((await runCandidates(db, result.runId)).map((row) => [row.channel_id, row]));
    expect(rows.get(id("x"))?.reason).toMatch(/bloqueado/);
    expect(rows.get(id("y"))?.reason).toMatch(/emissora/);
  });

  it("idioma em branco aceita áudio sem metadados", async () => {
    state.channels.push(ch("u", 3000, 30, [vid("Видеоигры", 2, 40_000)]));
    const result = await discoverFiltered(await context(), parseChannelSearch({ query: "Видеоигры", minVideos: 1 }));
    expect(result.added).toEqual([id("u")]);
    expect(await loadChannelSignals(db, id("u"), T0)).toMatchObject({ language: null, audioCounts: {} });
  });

  it("aplica faixas inclusivas de idade e inscritos antes de consultar uploads", async () => {
    const video = () => vid("Tema das faixas", 2, 40_000);
    state.channels = [
      ch("a", 1000, 30, [video()]),
      ch("b", 5000, 90, [video()]),
      ch("c", 999, 30, [video()]),
      ch("d", 5001, 30, [video()]),
      ch("e", 1000, 29, [video()]),
      ch("f", 5000, 91, [video()]),
    ];
    const filters = parseChannelSearch({ query: "Tema das faixas", minAgeDays: 30, maxAgeDays: 90, minSubs: 1000, maxSubs: 5000, minVideos: 1 });
    const playlistCalls = fake.calls.playlistItems ?? 0;
    const result = await discoverFiltered(await context(), filters, { dryRun: true });
    const rows = new Map((await runCandidates(db, result.runId)).map((row) => [row.channel_id, row]));
    expect(rows.get(id("a"))?.decision).toBe("skipped");
    expect(rows.get(id("b"))?.decision).toBe("skipped");
    expect(rows.get(id("c"))?.reason).toContain("inscritos");
    expect(rows.get(id("d"))?.reason).toContain("inscritos");
    expect(rows.get(id("e"))?.reason).toContain("29 dias");
    expect(rows.get(id("f"))?.reason).toContain("91 dias");
    expect(fake.calls.playlistItems).toBe(playlistCalls + 2);
    expect(() => parseChannelSearch({ ...filters, minSubs: 5001 })).toThrow("mínimo de inscritos");
    expect(() => parseChannelSearch({ ...filters, minAgeDays: 91 })).toThrow("idade mínima");
  });

  it("repescagem reavalia rejeitados com filtros novos, sem buscar de novo e sem repetir", async () => {
    state.channels = [
      ch("o", 3_000, 1_500, [vid("Tema antigo forte", 3, 300_000), vid("Tema antigo dois", 9, 90_000)]),
      ch("p", 3_000, 1_500, [vid("Tema antigo fraco", 3, 150_000), vid("Tema antigo baixo", 9, 2_000)]),
      ch("q", 3_000, 1_500, [vid("Tema pouco visto", 3, 20_000), vid("Tema pouco visto dois", 9, 40_000)]),
    ];
    const first = await discoverFiltered(await context(), parseChannelSearch({ query: "Tema", maxAgeDays: 730, days: 30, minVideos: 1 }));
    expect(first.rejected).toBe(3);
    // q apareceu com vídeo de menos de 100 mil views: fica fora com o corte padrão.
    expect((await rescueCandidates(db, { minSeenViews: 100_000, limit: 10 })).map((c) => c.channel_id)).toEqual([id("o"), id("p")]);
    // Corte prévio por idade e inscritos registrados, sem gastar cota.
    expect(await rescueCandidates(db, { minSeenViews: 0, limit: 10, maxAgeDays: 1000, now: T0 })).toEqual([]);
    expect(await rescueCandidates(db, { minSeenViews: 0, limit: 10, maxSubs: 2_999 })).toEqual([]);
    const searches = fake.calls.search ?? 0;
    const filters = { ...parseChannelSearch({ query: "x", maxAgeDays: 3650, days: 30, minViews: 30_000, minVideos: 2 }), query: "" };
    const rescued = await discoverRescue(await context(), filters, { minSeenViews: 100_000, limit: 10 });
    expect(fake.calls.search ?? 0).toBe(searches);
    expect(rescued.flatMap((r) => r.added)).toEqual([id("o")]);
    expect(rescued[0]!.rejected).toBe(1);
    expect(await channel("o")).toBeTruthy();
    // Quem já foi repescado não volta para a fila.
    expect(await rescueCandidates(db, { minSeenViews: 100_000, limit: 10 })).toEqual([]);
    expect((await rescueCandidates(db, { minSeenViews: 100_000, limit: 10, retry: true })).map((c) => c.channel_id)).toEqual([id("p")]);
  });

  it("busca alemão sem palavras-chave e identifica candidatos sem metadados", async () => {
    state.channels = [
      ch("d", 3000, 30, [
        { ...vid("Stadtgeschichte", 2, 40_000), audioLanguage: "de-DE" },
        { ...vid("Geschichte", 3, 30_000), audioLanguage: "de-AT" },
      ]),
      ch("u", 3000, 30, [vid("Unbekannt", 2, 40_000), vid("Ohne Metadaten", 3, 30_000)]),
      ch("p", 3000, 30, [
        { ...vid("História", 2, 40_000), audioLanguage: "pt" },
        { ...vid("Mistérios", 3, 30_000), audioLanguage: "pt" },
      ]),
    ];
    const filters = parseChannelSearch({ language: "de", days: 7, includeUncertainLanguage: true });
    const result = await discoverFiltered(await context(), filters);
    expect(result.added).toEqual([id("d"), id("u")]);
    const rows = new Map((await runCandidates(db, result.runId)).map((row) => [row.channel_id, row]));
    expect(rows.get(id("u"))?.reason).toMatch(/^Idioma incerto/);
    expect(rows.get(id("p"))?.decision).toBe("rejected");
    expect(() => parseChannelSearch({ days: 7 })).toThrow("Digite palavras-chave ou escolha um idioma.");
  });

  it("busca salva: filtra, adiciona os aprovados com nicho e registra cada decisão", async () => {
    const { niche, queryId } = await saveQuery();
    const [r] = await runQueries(await context());
    expect(r).toMatchObject({ searched: true, known: 1, rejected: 5, skipped: 0, quotaExhausted: false });
    expect(r!.added).toEqual([id("a"), id("b")]); // score 40 antes de 10
    // Busca separada: 1 chamada. Consultas gerais: vídeos 1 + canais 1 + coleta 4.
    expect(r!.unitsUsed).toBe(6);
    expect(r!.searchCallsUsed).toBe(1);

    expect(await channel("a")).toMatchObject({ niche_id: niche, discovered_via: "search", status: "active", median_views_long: 1050 });
    expect(await channel("k")).toMatchObject({ niche_id: niche, discovered_via: "manual" });
    expect(await channel("x")).toBeUndefined(); // vídeo fora da janela de 30 dias nem aparece

    const reasons = Object.fromEntries((await runCandidates(db, r!.runId)).map((c) => [c.channel_id, `${c.decision}:${c.reason ?? ""}`]));
    expect(reasons[id("g")]).toMatch(/^rejected:inscritos/);
    expect(reasons[id("o")]).toMatch(/^rejected:canal com/);
    expect(reasons[id("l")]).toMatch(/^rejected:vídeo com 500/);
    expect(reasons[id("r")]).toMatch(/^rejected:views\/inscrito/);
    expect(reasons[id("s")]).toMatch(/^rejected:só trouxe Short/);
    expect(reasons[id("k")]).toMatch(/^known/);

    expect(await getQuery(db, queryId)).toMatchObject({ runs: 1, channels_added: 2 });
    expect((await getQuery(db, queryId))!.last_run_at).toEqual(T0);
    expect(await dueQueries(db, new Date(T0.getTime() - 48 * H), 10)).toHaveLength(0);
    expect(await runQueries(await context())).toEqual([]); // nada vencido logo depois
  });

  it("respeita o limite de novos por busca", async () => {
    await saveQuery();
    const [r] = await runQueries(await context(), { maxNew: 1 });
    expect(r!.added).toEqual([id("a")]);
    expect(r!.skipped).toBe(1);
    const b = (await runCandidates(db, r!.runId)).find((c) => c.channel_id === id("b"));
    expect(b).toMatchObject({ decision: "skipped", reason: expect.stringMatching(/limite de 1/) });
  });

  it("--dry-run não adiciona nem marca a busca como executada", async () => {
    const { queryId } = await saveQuery();
    const [r] = await runQueries(await context(), { dryRun: true });
    expect(r!.added).toEqual([]);
    expect(r!.skipped).toBe(2);
    expect(await channel("a")).toBeUndefined();
    expect((await getQuery(db, queryId))!.last_run_at).toBeNull();
  });

  it("para sem erro quando a cota acaba no meio da descoberta", async () => {
    await saveQuery();
    const [r] = await runQueries(await context({ ...DEFAULT_RULES, dailyQuota: 2 + 3, quotaReserve: 0 }));
    // 3 unidades já usadas; sobram 2 gerais para vídeos + canais. Busca usa outro limite.
    expect(r!.quotaExhausted).toBe(true);
    expect(r!.added).toEqual([]);
    const a = (await runCandidates(db, r!.runId)).find((c) => c.channel_id === id("a"));
    expect(a).toMatchObject({ decision: "skipped", reason: expect.stringMatching(/cota/) });
  });

  it("similares: usa o título do vídeo outlier e não repete o vídeo", async () => {
    const sources = await videosForSimilar(db, new Date(T0.getTime() - 30 * D), 5, 3);
    expect(sources.map((s) => s.title)).toEqual(["Mistério da floresta antiga"]);
    const [r] = await discoverSimilar(await context(), sources);
    expect(r).toMatchObject({ kind: "similar", searched: true });
    expect(r!.added).toEqual([id("a"), id("b")]);
    expect(await channel("a")).toMatchObject({ discovered_via: "similar" });
    // O vídeo de origem sai da fila; os outliers dos canais recém-achados entram (bola de neve).
    const next = (await videosForSimilar(db, new Date(T0.getTime() - 30 * D), 5, 3)).map((s) => s.title);
    expect(next).toEqual(["Mistério da floresta sombria", "O mistério da floresta proibida"]);
  });

  it("relacionados: lê as seções de destaque e herda o nicho do canal de origem", async () => {
    const niche = await upsertNiche(db, "Culinária");
    await db.query("update channels set niche_id = $1 where channel_id = $2", [niche, id("k")]);
    const r = await discoverRelated(await context(), 10);
    expect(r.added).toEqual([id("z")]);
    expect(await channel("z")).toMatchObject({ discovered_via: "related", niche_id: niche });
    expect((await channel("k"))!.sections_checked_at).toEqual(T0);
    const again = await discoverRelated(await context(), 10);
    expect(again.channelsSeen).toBe(0); // "k" já foi lido; "z" não destaca ninguém
  });

  it("fila de prioridade: canal quente volta em 12 h", async () => {
    // "k": 1º vídeo há 20 dias (histórico completo) → canal novo → quente.
    expect(await channel("k")).toMatchObject({ refresh_interval_hours: 12 });
    expect(await listDueChannels(db, new Date(T0.getTime() + 11 * H), 24, 10)).toEqual([]);
    expect(await listDueChannels(db, new Date(T0.getTime() + 13 * H), 24, 10)).toEqual([id("k")]);
  });
});
