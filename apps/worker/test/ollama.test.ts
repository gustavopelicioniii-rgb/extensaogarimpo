import { describe, expect, it } from "vitest";
import { z } from "zod";
import { LlmAuthError, LlmImageError, LlmOutputError } from "../src/ai/llm";
import { spawnSync } from "node:child_process";
import { gridImage, ollamaHost, OllamaLlm } from "../src/ai/ollama";
import { aiConfigured, aiProvider, freeAiMode } from "../src/ai/openrouter";

const req = (content: Parameters<OllamaLlm["completeJson"]>[0]["content"]) => ({
  system: "s",
  content,
  schema: z.object({ ok: z.boolean() }),
  jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
});

describe("Ollama (modelo local)", () => {
  it("baixa capas do YouTube, envia em base64 e valida o JSON", async () => {
    const calls: { url: string; body?: unknown }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (String(url).startsWith("https://i.ytimg.com/")) return new Response(new Uint8Array([1, 2, 3]));
      return Response.json({ model: "gemma3:4b", message: { content: '{"ok":true}' }, prompt_eval_count: 10, eval_count: 3 });
    }) as typeof fetch;
    const llm = new OllamaLlm({ fetchImpl, host: "http://127.0.0.1:11434" });
    const res = await llm.completeJson(req([{ type: "text", text: "oi" }, { type: "image", source: { type: "url", url: "https://i.ytimg.com/vi/x/hqdefault.jpg" } }]));
    expect(res.data).toEqual({ ok: true });
    expect(res.usage).toMatchObject({ model: "ollama/gemma3:4b", costUsd: 0 });
    const chat = calls.find((c) => c.url.endsWith("/api/chat"))!.body as { messages: { images?: string[] }[]; format: unknown; stream: boolean };
    expect(chat.messages[1]!.images).toEqual([Buffer.from([1, 2, 3]).toString("base64")]);
    expect(chat.stream).toBe(false);
    expect(chat.format).toMatchObject({ type: "object" });
  });

  it("recusa imagens fora do YouTube, modelo ausente e JSON inválido", async () => {
    const ok = (content: string) => (async () => Response.json({ message: { content } })) as unknown as typeof fetch;
    await expect(new OllamaLlm({ fetchImpl: ok("{}"), host: "http://127.0.0.1:1" }).completeJson(req([{ type: "image", source: { type: "url", url: "https://evil.example/a.jpg" } }]))).rejects.toBeInstanceOf(LlmImageError);
    await expect(new OllamaLlm({ fetchImpl: ok("não é json"), host: "http://127.0.0.1:1" }).completeJson(req([{ type: "text", text: "x" }]))).rejects.toBeInstanceOf(LlmOutputError);
    const missing = (async () => new Response("model not found", { status: 404 })) as unknown as typeof fetch;
    await expect(new OllamaLlm({ fetchImpl: missing, host: "http://127.0.0.1:1" }).completeJson(req([{ type: "text", text: "x" }]))).rejects.toBeInstanceOf(LlmAuthError);
  });

  it("tenta de novo em erro 500 e, se insistir, falha só o pedido", async () => {
    let calls = 0;
    const flaky = (async () => (++calls < 3 ? new Response("boom", { status: 500 }) : Response.json({ message: { content: '{"ok":true}' } }))) as unknown as typeof fetch;
    const llm = new OllamaLlm({ fetchImpl: flaky, host: "http://127.0.0.1:1", sleep: async () => undefined });
    expect((await llm.completeJson(req([{ type: "text", text: "x" }]))).data).toEqual({ ok: true });
    expect(calls).toBe(3);
    const always = (async () => new Response("boom", { status: 500 })) as unknown as typeof fetch;
    await expect(new OllamaLlm({ fetchImpl: always, host: "http://127.0.0.1:1", sleep: async () => undefined }).completeJson(req([{ type: "text", text: "x" }]))).rejects.toBeInstanceOf(LlmOutputError);
  });

  it("pedido sem resposta tenta de novo; pula só o canal se o Ollama segue no ar e para o lote se caiu", async () => {
    let chats = 0;
    const hang = (async (url: string) => {
      if (String(url).endsWith("/api/version")) return Response.json({ version: "x" });
      if (++chats < 3) throw new TypeError("fetch failed");
      return Response.json({ message: { content: '{"ok":true}' } });
    }) as unknown as typeof fetch;
    const ok = await new OllamaLlm({ fetchImpl: hang, host: "http://127.0.0.1:1", sleep: async () => undefined }).completeJson(req([{ type: "text", text: "x" }]));
    expect(ok.data).toEqual({ ok: true });
    expect(chats).toBe(3);

    const upButStuck = (async (url: string) => {
      if (String(url).endsWith("/api/version")) return Response.json({ version: "x" });
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(new OllamaLlm({ fetchImpl: upButStuck, host: "http://127.0.0.1:1", sleep: async () => undefined }).completeJson(req([{ type: "text", text: "x" }]))).rejects.toBeInstanceOf(LlmOutputError);

    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(new OllamaLlm({ fetchImpl: down, host: "http://127.0.0.1:1", sleep: async () => undefined }).completeJson(req([{ type: "text", text: "x" }]))).rejects.toBeInstanceOf(LlmAuthError);
  });

  it("só aceita servidor do Ollama neste computador e é tratado como grátis", () => {
    expect(ollamaHost({ OLLAMA_HOST: "localhost:11434" })).toBe("http://localhost:11434");
    expect(() => ollamaHost({ OLLAMA_HOST: "http://192.168.0.5:11434" })).toThrow(LlmAuthError);
    expect(aiProvider({ AI_PROVIDER: "ollama" })).toBe("ollama");
    expect(freeAiMode({ AI_PROVIDER: "ollama" })).toBe(true);
    expect(aiConfigured({ AI_PROVIDER: "ollama" })).toBe(true);
    expect(aiProvider({})).toBe("openrouter-free");
  });
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
const PIXEL = hasFfmpeg
  ? spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=red:s=32x24", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "-"]).stdout.toString("base64")
  : "";
describe.skipIf(!hasFfmpeg)("grade de imagens", () => {
  it("junta várias imagens numa só e ignora uma imagem sozinha", async () => {
    expect(await gridImage([PIXEL])).toBeNull();
    const grid = await gridImage([PIXEL, PIXEL, PIXEL, PIXEL, PIXEL]);
    expect(grid && Buffer.from(grid, "base64").subarray(0, 2).toString("hex")).toBe("ffd8");
  });
});
