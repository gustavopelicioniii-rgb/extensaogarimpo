import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { AUDIO_LIMIT, createProductionClient, ProductionError, TRANSCRIPT_LIMIT, validProductionVideo } from "../ai/production";
import type { Db } from "../db/client";
import { VIDEO_SELECT, toVideoCard } from "../db/panel-repo";
import { localTitleMold } from "../jobs/local-titles";

export function registerProductionRoutes(app: Hono, db: Db, client: ReturnType<typeof createProductionClient>, enabled: boolean) {
  const limited = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json({ error: "Arquivo ou texto acima do limite." }, 413) });
  const busy = new Set<string>();
  async function single<T>(kind: string, run: () => Promise<T>) {
    if (busy.has(kind)) throw new ProductionError("Já há um pedido desse tipo em andamento. Aguarde.", 503);
    busy.add(kind);
    try { return await run(); } finally { busy.delete(kind); }
  }

  app.get("/api/production", (c) => c.json({ openai: enabled }));
  app.get("/api/production/video/:id", async (c) => {
    const id = c.req.param("id");
    if (!validProductionVideo(id)) return c.json({ error: "ID de vídeo inválido." }, 400);
    const { rows } = await db.query<Record<string, unknown>>(`${VIDEO_SELECT} where v.video_id = $1`, [id]);
    const video = rows[0] ? toVideoCard(rows[0]) : null;
    const template = video ? video.titleTemplate ?? localTitleMold(video.title)?.template ?? null : null;
    return c.json({ video, template });
  });

  app.post("/api/production/thumbnail", limited(10_000), async (c) => {
    if (!enabled) return c.json({ error: "Geração paga de imagem desativada. O modo gratuito permite estudar referências e salvar versões próprias." }, 503);
    const data = await c.req.json().catch(() => null);
    if (!validProductionVideo(data?.videoId) || typeof data?.brief !== "string") return c.json({ error: "Escolha um vídeo e informe a ideia." }, 400);
    return c.json(await single("thumbnail", () => client.thumbnail(data.videoId, data.brief)));
  });

  app.get("/api/production/transcript/:id", async (c) => {
    const id = c.req.param("id");
    if (!validProductionVideo(id)) return c.json({ error: "ID de vídeo inválido." }, 400);
    const { rows } = await db.query<{ text: string; source: string; language: string | null; kind: string | null; updatedAt: string }>(
      `select transcript as text, source, language, caption_kind as kind, updated_at as "updatedAt"
         from production_transcripts where video_id = $1`, [id],
    );
    return c.json({ transcript: rows[0] ?? null });
  });

  const store = async (id: string, text: string, source: string) => {
    if (!text.trim()) throw new ProductionError("A transcrição está vazia.");
    if (text.length > TRANSCRIPT_LIMIT) throw new ProductionError("O texto é longo demais para salvar.", 413);
    await db.query(`insert into production_transcripts (video_id, transcript, source) values ($1, $2, $3)
      on conflict (video_id) do update set transcript = excluded.transcript, source = excluded.source, updated_at = now()`, [id, text.trim(), source]);
    return { text: text.trim(), source };
  };

  app.post("/api/production/transcript/:id", limited(3_100_000), async (c) => {
    const id = c.req.param("id");
    const data = await c.req.json().catch(() => null);
    if (!validProductionVideo(id) || typeof data?.text !== "string") return c.json({ error: "Informe um vídeo e um texto." }, 400);
    return c.json(await store(id, data.text, "manual"));
  });

  app.post("/api/ext/production/transcript", limited(3_100_000), async (c) => {
    const data = await c.req.json().catch(() => null);
    if (!validProductionVideo(data?.videoId) || typeof data?.text !== "string") return c.json({ error: "Legenda ou vídeo inválido." }, 400);
    return c.json(await store(data.videoId, data.text, "youtube"));
  });

  app.post("/api/production/audio", limited(AUDIO_LIMIT + 32_768), async (c) => {
    if (!enabled) return c.json({ error: "Transcrição paga desativada. Importe uma legenda ou transcrição própria." }, 503);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    const id = form?.get("videoId");
    if (!(file instanceof File) || (id && !validProductionVideo(id))) return c.json({ error: "Escolha um arquivo e confira o vídeo selecionado." }, 400);
    const { text } = await single("audio", () => client.transcribe(file));
    return c.json(validProductionVideo(id) ? await store(id, text, "openai") : { text, source: "openai" });
  });
}
