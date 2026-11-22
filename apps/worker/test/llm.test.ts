import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ClaudeLlm, LlmAuthError, LlmOutputError, LlmRefusalError } from "../src/ai/llm";

type CreateParams = Record<string, unknown>;

/** Cliente falso com a mesma forma de `client.beta.messages.create`. */
function fakeClient(reply: (params: CreateParams) => unknown) {
  const calls: CreateParams[] = [];
  const client = {
    beta: {
      messages: {
        create: async (params: CreateParams) => {
          calls.push(params);
          return reply(params);
        },
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

const message = (over: Record<string, unknown>) => ({
  model: "claude-opus-5-5",
  stop_reason: "end_turn",
  stop_details: null,
  content: [{ type: "text", text: '{"ok":true}' }],
  usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 50 },
  ...over,
});

const req = {
  system: "s",
  content: [{ type: "text" as const, text: "oi" }],
  jsonSchema: { type: "object", additionalProperties: false, required: ["ok"], properties: { ok: { type: "boolean" } } },
  schema: z.object({ ok: z.boolean() }),
};

describe("ClaudeLlm", () => {
  it("Opus 5.5: structured outputs, esforço baixo e fallback do servidor", async () => {
    const { client, calls } = fakeClient(() => message({}));
    const res = await new ClaudeLlm({ client }).completeJson(req);
    expect(res).toEqual({ data: { ok: true }, usage: { model: "claude-opus-5-5", inputTokens: 150, outputTokens: 20 } });
    expect(calls[0]).toMatchObject({
      model: "claude-opus-5-5",
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: req.jsonSchema } },
    });
    expect(calls[0]).not.toHaveProperty("thinking");
  });

  it("Haiku 5.5: sem fallback do servidor (não é suportado)", async () => {
    const { client, calls } = fakeClient(() => message({ model: "claude-haiku-5-5" }));
    await new ClaudeLlm({ client, model: "claude-haiku-5-5" }).completeJson(req);
    expect(calls[0]).not.toHaveProperty("fallbacks");
    expect(calls[0]).not.toHaveProperty("betas");
    expect(calls[0]).toMatchObject({ output_config: { effort: "low" } });
  });

  it("recusa, resposta cortada e JSON fora do schema viram erros tipados com o uso", async () => {
    const refusal = fakeClient(() => message({ stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" }, content: [] }));
    const e1 = await new ClaudeLlm({ client: refusal.client }).completeJson(req).catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(LlmRefusalError);
    expect((e1 as LlmRefusalError).message).toContain("cyber");
    expect((e1 as LlmRefusalError).usage.inputTokens).toBe(150);

    const cut = fakeClient(() => message({ stop_reason: "max_tokens" }));
    await expect(new ClaudeLlm({ client: cut.client }).completeJson(req)).rejects.toBeInstanceOf(LlmOutputError);

    const bad = fakeClient(() => message({ content: [{ type: "text", text: '{"ok":"talvez"}' }] }));
    await expect(new ClaudeLlm({ client: bad.client }).completeJson(req)).rejects.toBeInstanceOf(LlmOutputError);
  });

  it("sem credencial: erro de autenticação claro", async () => {
    const { client } = fakeClient(() => {
      throw new Error("Could not resolve authentication method. Expected one of apiKey, authToken…");
    });
    await expect(new ClaudeLlm({ client }).completeJson(req)).rejects.toBeInstanceOf(LlmAuthError);
  });
});
