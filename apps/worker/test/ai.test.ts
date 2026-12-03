import { DEFAULT_RULES, type Rules } from "@minerador/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LlmAuthError, LlmImageError, LlmRefusalError, type JsonRequest, type JsonResult, type Llm } from "../src/ai/llm";
import { addAiUsage, aiUsageSince, channelsForReview, listMolds, setFacelessManual } from "../src/db/ai-repo";
import { openMemoryDb, type Db } from "../src/db/client";
import { listNiches, upsertNiche } from "../src/db/discovery-repo";
import { migrate } from "../src/db/migrate";
import { listChannels } from "../src/db/repo";
import { classifyChannels } from "../src/jobs/classify";
import { AUDIO_METADATA_SOURCE, currentChannelAssessments, listChannelAssessments, saveManualAssessment } from "../src/db/assessment-repo";
import { refreshChannels } from "../src/jobs/refresh";
import { findSimilarChannels } from "../src/jobs/similar";
import { analyzeTitles } from "../src/jobs/titles";
import { YouTubeClient } from "../src/youtube/client";
import { QuotaManager } from "../src/youtube/quota";
import { fakeYouTube, type FakeChannel, type FakeVideo } from "./fake-youtube";

const D = 86_400_000;
const T0 = new Date("2026-11-10T12:00:00Z");
const id = (c: string) => "UC" + c.repeat(22);
let seq = 0;
const vid = (title: string, daysAgo: number, views: number, duration = "PT12M"): FakeVideo => ({
  id: `t${String(++seq).padStart(10, "0")}`,
  title,
  publishedAt: new Date(T0.getTime() - daysAgo * D).toISOString(),
  duration,
  views,
});
const channel = (key: string, title: string, videos: FakeVideo[]): FakeChannel => ({
  id: id(key),
  title,
  handle: `@${key}`,
  subs: 5_000,
  views: 100_000,
  createdAt: new Date(T0.getTime() - 200 * D).toISOString(),
  videos,
});

const CHANNELS = [
  channel("a", "Sussurros do Além", [
    vid("A casa assombrada do fim da rua", 20, 1000),
    vid("O fantasma da estrada velha", 15, 1100),
    vid("Lenda urbana do cemitério esquecido", 10, 900),
    vid("7 casas assombradas que ninguém quis comprar", 5, 60_000),
    vid("Fantasma aparece em vídeo #shorts", 3, 9_000, "PT40S"),
  ]),
  channel("b", "Contos da Meia-Noite", [
    vid("Fantasma na casa abandonada", 20, 2000),
    vid("Cemitério assombrado à meia-noite", 15, 2100),
    vid("A lenda da noiva do cemitério", 10, 1900),
    vid("5 casas assombradas que ninguém quis visitar", 6, 30_000),
  ]),
  channel("c", "Cozinha da Vovó", [
    vid("Bolo de chocolate fácil", 20, 3000),
    vid("Receita de pão caseiro", 15, 3100),
    vid("Pudim de leite condensado perfeito", 10, 2900),
  ]),
];

type Responder = (req: JsonRequest<unknown>, call: number) => unknown;

/** LLM falso: registra as requisições e responde pelo `responder` (ou lança o que ele lançar). */
class FakeLlm implements Llm {
  readonly model = "claude-opus-5-5";
  readonly requests: JsonRequest<unknown>[] = [];
  constructor(private readonly responder: Responder) {}
  async completeJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    this.requests.push(req as JsonRequest<unknown>);
    const data = req.schema.parse(this.responder(req as JsonRequest<unknown>, this.requests.length));
    return { data, usage: { model: this.model, inputTokens: 1000, outputTokens: 200 } };
  }
}

const text = (req: JsonRequest<unknown>) =>
  req.content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
const images = (req: JsonRequest<unknown>) =>
  req.content.flatMap((b) => (b.type === "image" && b.source.type === "url" ? [b.source.url] : []));

const classification = (over: Record<string, unknown> = {}) => ({
  faceless: true,
  confidence: 0.92,
  presenter: "narracao_voz",
  reason: "Capas com ilustrações, ninguém aparece",
  niche: "Histórias de terror",
  subniche: "Casas assombradas",
  content_format: "Narração sobre imagens de IA",
  language: "pt",
  summary: "Histórias de assombração narradas.",
  ...over,
});

const byChannel: Responder = (req) => {
  const t = text(req);
  if (t.includes("Cozinha da Vovó")) {
    return classification({ faceless: false, confidence: 0.55, presenter: "rosto_aparece", niche: "Culinária", subniche: "Receitas caseiras" });
  }
  return classification();
};

describe("IA: classificação, moldes e similares", () => {
  let db: Db;
  const rules: Rules = { ...DEFAULT_RULES, aiConcurrency: 1 };
  const ctx = (llm: Llm, r: Rules = rules) => ({ db, llm, rules: r, clock: () => T0 });
  const row = async (key: string) =>
    (await db.query<Record<string, unknown>>("select * from channels where channel_id = $1", [id(key)])).rows[0]!;

  beforeEach(async () => {
    db = await openMemoryDb();
    await migrate(db);
    const fake = fakeYouTube({ channels: CHANNELS });
    const quota = new QuotaManager(db, rules, () => T0);
    const yt = new YouTubeClient({ apiKey: "k", quota, fetchImpl: fake.fetchImpl, sleep: async () => undefined });
    await refreshChannels({ db, yt, rules, clock: () => T0 }, CHANNELS.map((c) => c.id));
  });
  afterEach(async () => db.close());

  it("classifica sempre num nicho-mãe do catálogo e mostra o catálogo à IA", async () => {
    const llm = new FakeLlm(byChannel);
    const r = await classifyChannels(ctx(llm), [id("a"), id("b"), id("c")]);
    expect(r).toMatchObject({ classified: 3, faceless: 2, errors: [], stoppedByBudget: false });
    expect(r.costUsd).toBeCloseTo(3 * (1000 * 4 + 200 * 20) / 1e6, 9);

    expect(await row("a")).toMatchObject({
      is_faceless: true,
      faceless_confidence: 0.92,
      faceless_source: "ai",
      presenter: "narracao_voz",
      subniche: "Casas assombradas",
      ai_model: "claude-opus-5-5",
      ai_error: null,
    });
    const niches = await listNiches(db);
    expect(niches.map((n) => [n.name, n.channels])).toEqual([
      ["Estilo de vida", 1],
      ["Histórias de terror", 2],
    ]);
    // "Culinária" (fora do catálogo) cai em "Estilo de vida"; toda chamada recebe o catálogo inteiro.
    expect(text(llm.requests[1]!)).toContain("Nichos-mãe (escolha um): Histórias de terror; True crime");

    const usage = await aiUsageSince(db, new Date(T0.getTime() - D));
    expect(usage).toMatchObject([{ model: "claude-opus-5-5", requests: 3, input_tokens: 3000, output_tokens: 600 }]);
  });

  it("envia avatar e capas em hqdefault, vídeos longos antes dos Shorts", async () => {
    const llm = new FakeLlm(byChannel);
    await classifyChannels(ctx(llm, { ...rules, aiThumbnailsPerChannel: 4 }), [id("a")]);
    const urls = images(llm.requests[0]!);
    expect(urls[0]).toBe(`https://yt3.example/${id("a")}.jpg`);
    expect(urls).toHaveLength(5);
    expect(urls.slice(1).every((u) => /^https:\/\/i\.ytimg\.com\/vi\/t\d+\/hqdefault\.jpg$/.test(u))).toBe(true);
    expect(text(llm.requests[0]!)).toContain("[Short] Fantasma aparece em vídeo #shorts");
    expect(urls.join()).not.toContain(CHANNELS[0]!.videos[4]!.id); // o Short ficou de fora das 4 capas
  });

  it("não sobrescreve nicho já definido nem correção manual de rosto", async () => {
    const mine = await upsertNiche(db, "Meu nicho");
    await db.query("update channels set niche_id = $1 where channel_id = $2", [mine, id("a")]);
    await setFacelessManual(db, id("a"), false);
    await classifyChannels(ctx(new FakeLlm(byChannel)), [id("a")]);
    expect(await row("a")).toMatchObject({ niche_id: mine, is_faceless: false, faceless_source: "manual", subniche: "Casas assombradas" });
    expect((await listNiches(db)).map((n) => n.name)).toEqual(["Meu nicho"]); // nenhum nicho órfão
  });

  it("recusa vira erro do canal sem parar o lote", async () => {
    const llm = new FakeLlm((req) => {
      if (text(req).includes("Contos da Meia-Noite")) {
        throw new LlmRefusalError("Claude recusou (cyber)", { model: "claude-opus-5-5", inputTokens: 500, outputTokens: 0 });
      }
      return byChannel(req, 0);
    });
    const r = await classifyChannels(ctx(llm), [id("a"), id("b"), id("c")]);
    expect(r.classified).toBe(2);
    expect(r.errors).toEqual([{ channelId: id("b"), error: "Claude recusou (cyber)" }]);
    expect(await row("b")).toMatchObject({ ai_error: "Claude recusou (cyber)", is_faceless: null });
    expect((await row("b")).ai_classified_at).toEqual(T0);
  });

  it("imagem recusada: tenta de novo só com texto", async () => {
    const llm = new FakeLlm((req, call) => {
      if (call === 1) throw new LlmImageError("Could not process image");
      return classification({ faceless: false, presenter: "rosto_aparece", confidence: 0.99 });
    });
    const r = await classifyChannels(ctx(llm), [id("a")]);
    expect(r.classified).toBe(1);
    expect(images(llm.requests[1]!)).toEqual([]);
    expect(text(llm.requests[1]!)).toContain("As imagens não puderam ser carregadas");
    expect(await row("a")).toMatchObject({ is_faceless: null, presenter: "incerto", faceless_confidence: null, ai_language: null });
    const face = (await currentChannelAssessments(db, id("a"))).find(a => a.facet === "faceless")!;
    expect(face).toMatchObject({ value: null, status: "unknown", method: "titles_only", confidence: null, model: llm.model });
    expect(face.evidence.every(e => e.kind === "title" || e.kind === "channel_metadata")).toBe(true);
    expect((await channelsForReview(db, 0.7, 10)).map(c => c.channel_id)).toContain(id("a"));
  });

  it("capas geram somente inferência e idioma vem dos metadados, não da resposta da IA", async () => {
    await db.query("update videos set default_audio_language='de-DE',live_status='none' where channel_id=$1", [id("a")]);
    await classifyChannels(ctx(new FakeLlm(() => classification({ language: "en" }))), [id("a")]);
    expect(await row("a")).toMatchObject({ is_faceless: true, ai_language: "de" });
    const assessments = await listChannelAssessments(db, id("a"));
    expect(assessments).toHaveLength(3);
    expect(assessments.find(a => a.facet === "faceless")).toMatchObject({ status: "inferred", method: "thumbnails", value: true });
    expect(assessments.find(a => a.facet === "language")).toMatchObject({ value: "de", source: AUDIO_METADATA_SOURCE,
      method: "audio_metadata", model: null, status: "inferred" });
  });

  it("reclassificação mantém os motivos e a indeterminação de revisões manuais", async () => {
    await db.query("update videos set default_audio_language='en',live_status='none' where channel_id=$1", [id("a")]);
    for (const facet of ["faceless", "language", "niche"] as const) await saveManualAssessment(db, {
      channelId: id("a"), facet, value: null, reason: "A amostra não é suficiente para decidir.", reviewedBy: "revisor",
    }, T0);
    await classifyChannels(ctx(new FakeLlm(byChannel)), [id("a")]);
    expect(await row("a")).toMatchObject({ is_faceless: null, faceless_source: "manual", presenter: "incerto",
      faceless_reason: "A amostra não é suficiente para decidir.", ai_language: null, niche_id: null });
    const current = await currentChannelAssessments(db, id("a"));
    expect(current).toHaveLength(3);
    expect(current.every(a => a.method === "manual_review" && a.value === null)).toBe(true);
    expect(await listChannelAssessments(db, id("a"))).toHaveLength(6);
  });

  it("credencial inválida interrompe tudo", async () => {
    const llm = new FakeLlm(() => {
      throw new LlmAuthError("Claude recusou a credencial");
    });
    await expect(classifyChannels(ctx(llm), [id("a"), id("b")])).rejects.toBeInstanceOf(LlmAuthError);
    expect(llm.requests).toHaveLength(1);
  });

  it("orçamento diário estourado: não chama a API", async () => {
    await addAiUsage(db, T0, "claude-opus-5-5", 1_000_000, 0); // US$ 4 gastos hoje
    const llm = new FakeLlm(byChannel);
    const r = await classifyChannels(ctx(llm, { ...rules, aiDailyBudgetUsd: 2 }), [id("a")]);
    expect(r.stoppedByBudget).toBe(true);
    expect(llm.requests).toHaveLength(0);
  });

  it("review lista baixa confiança; --faceless filtra canais", async () => {
    await classifyChannels(ctx(new FakeLlm(byChannel)), [id("a"), id("b"), id("c")]);
    expect((await channelsForReview(db, 0.7, 10)).map((r) => r.channel_id)).toEqual([id("c")]);
    const faceless = await listChannels(db, { sort: "outlier", limit: 10, facelessOnly: true });
    expect(faceless.map((c) => c.channel_id).sort()).toEqual([id("a"), id("b")]);
  });

  it("moldes: analisa títulos outlier em lote e agrupa pelo molde", async () => {
    const llm = new FakeLlm((req) => {
      const lines = text(req).split("\n").filter((l) => /^\d+\. /.test(l));
      return {
        items: lines.map((l) => {
          const [n] = l.split(".");
          return { id: n, template: "[NÚMERO] casas assombradas que ninguém quis [AÇÃO]", trigger: "medo", theme: "casas assombradas" };
        }),
      };
    });
    const r = await analyzeTitles(ctx(llm), { limit: 50, minOutlier: 2 });
    // Outliers ≥ 2: os dois vídeos "N casas assombradas…" (o Short é comparado com a mediana de Shorts, que não existe).
    expect(r).toMatchObject({ analyzed: 2, batches: 1, errors: [] });
    const molds = await listMolds(db, { since: new Date(T0.getTime() - 90 * D), minCount: 2, limit: 10 });
    expect(molds).toHaveLength(1);
    expect(molds[0]).toMatchObject({ videos: 2, channels: 2, trigger: "medo" });
    expect(molds[0]!.avg_outlier).toBeGreaterThan(10);
    expect(molds[0]!.examples[0]!.t).toBe("7 casas assombradas que ninguém quis comprar");
    expect(await analyzeTitles(ctx(llm), { limit: 50, minOutlier: 2 })).toMatchObject({ analyzed: 0, batches: 0 });
  });

  it("similares: canal de terror mais perto do outro de terror que do de culinária", async () => {
    const hits = await findSimilarChannels(db, [id("a")], { limit: 5 });
    expect(hits[0]!.id).toBe(id("b"));
    expect(hits.map((h) => h.id)).not.toContain(id("a"));
    expect(hits.find((h) => h.id === id("c"))).toBeUndefined();
  });
});
