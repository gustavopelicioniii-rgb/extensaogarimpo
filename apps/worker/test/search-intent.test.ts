import { describe, expect, it } from "vitest";
import type { JsonRequest, Llm } from "../src/ai/llm";
import { LlmOutputError } from "../src/ai/llm";
import { interpretSearch } from "../src/jobs/search-intent";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createApp } from "../src/server/app";
import { TaskManager } from "../src/server/tasks";

const now = new Date("2026-11-30T12:00:00Z");
const fake = (data: unknown, seen: JsonRequest<unknown>[] = []): Llm => ({
  model: "gemma3:4b",
  async completeJson<T>(req: JsonRequest<T>) {
    seen.push(req as JsonRequest<unknown>);
    return { data: req.schema.parse(data), usage: { model: "gemma3:4b", inputTokens: 1, outputTokens: 1 } };
  },
});

describe("interpretSearch", () => {
  it("usa a IA para virar o pedido em termos e filtros", async () => {
    const seen: JsonRequest<unknown>[] = [];
    const r = await interpretSearch(fake({ target: "channels", searchTerms: ["car review", "motorcycle review"], language: "en", region: null, maxChannelAgeDays: 90, periodDays: null, minViews: null, minSubs: null, maxSubs: null, faceless: null }, seen),
      "quero canais com menos de 90 dias em inglês que fala sobre carros e motos", now);
    expect(r.method).toBe("ia");
    expect(r.criteria).toMatchObject({ aba: "canais", fonte: "youtube", q: "car review | motorcycle review", language: "en", maxAge: "90" });
    expect(seen[0]!.system).toContain("2026-11-30");
    expect(JSON.stringify(seen[0]!.content)).toContain("carros e motos");
  });

  it("cai nas regras locais quando a IA falha ou devolve algo fora do formato", async () => {
    const broken: Llm = { model: "x", completeJson: async () => { throw new LlmOutputError("JSON inválido", null); } };
    const r = await interpretSearch(broken, "canais com menos de 90 dias em inglês sobre carros", now);
    expect(r.method).toBe("regras-locais-v1");
    expect(r.aiError).toMatch(/JSON/);
    expect(r.criteria).toMatchObject({ aba: "canais", language: "en", maxAge: "90", fonte: "youtube" });
    const invalid = await interpretSearch(fake({ target: "channels", searchTerms: [] }), "canais de carros", now);
    expect(invalid.method).toBe("regras-locais-v1");
    expect((await interpretSearch(null, "vídeos de culinária", now)).method).toBe("regras-locais-v1");
  });
});

it("rota /api/research/intent/ai responde com a leitura da IA e valida o texto", async () => {
  const db = await openMemoryDb();
  try {
    await migrate(db);
    const tasks = new TaskManager({ db, hasYoutubeKey: false, youtube: async () => { throw new Error("unused"); }, ai: async () => null });
    const llm = fake({ target: "videos", searchTerms: ["lofi beats"], language: null, region: "US", maxChannelAgeDays: null, periodDays: 30, minViews: 100000, minSubs: null, maxSubs: null, faceless: null });
    const app = createApp({ db, tasks, clock: () => now, searchLlm: async () => llm, meta: { claudeKey: false, youtubeKey: false, claudeModel: "", scheduler: false } });
    const ok = await app.request("/api/research/intent/ai", { method: "POST", headers: { "content-type": "application/json", host: "127.0.0.1:5177" }, body: JSON.stringify({ text: "vídeos de lofi nos EUA com mais de 100 mil views" }) });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ method: "ia", criteria: { aba: "videos", q: "lofi beats", country: "US", days: "30", minViews: "100000" } });
    const empty = await app.request("/api/research/intent/ai", { method: "POST", headers: { "content-type": "application/json", host: "127.0.0.1:5177" }, body: JSON.stringify({ text: " " }) });
    expect(empty.status).toBe(400);
  } finally {
    await db.close();
  }
});
