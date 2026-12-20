// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkMonetization } from "../src/content/monetization";
import { retryWait } from "../src/content/lookups";

const CHANNEL = "UC" + "a".repeat(22);
const LIST = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"].map((id) => `"videoId":"${id}"`).join(",");
const VIDEO = '{"playabilityStatus":{"status":"OK"},"adPlacements":[{}],"lengthSeconds":"900"}';
const ROBOT = '{"playabilityStatus":{"status":"LOGIN_REQUIRED","reason":"Faça login para confirmar que você não é um robô"}}';
let store: Record<string, unknown>;
const sent = vi.fn();

beforeEach(() => {
  store = {};
  sent.mockReset().mockResolvedValue({ ok: true, status: 200, data: { saved: true, earnings: null } });
  vi.stubGlobal("chrome", {
    storage: { local: { get: async (k: string) => ({ [k]: store[k] }), set: async (v: object) => void Object.assign(store, v) } },
    runtime: { sendMessage: sent },
  });
});
afterEach(() => vi.unstubAllGlobals());

it("envia a conferência completa quando o YouTube responde", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(url.includes("/channel/") ? LIST : VIDEO)));
  await checkMonetization(CHANNEL);
  expect(sent.mock.calls[0]![0].body).toMatchObject({ videosChecked: 3, videosWithAds: 3 });
});

it.each([
  ["página de robô", () => new Response(ROBOT)],
  ["HTTP 429", () => new Response("", { status: 429 })],
])("%s: para na hora, não grava nada e não volta a pedir", async (_name, reply) => {
  const fetcher = vi.fn(async (url: string) => (url.includes("/channel/") ? new Response(LIST) : reply()));
  vi.stubGlobal("fetch", fetcher);
  await expect(checkMonetization(CHANNEL)).rejects.toThrow("pediu menos acessos");
  expect(fetcher).toHaveBeenCalledTimes(2);
  await expect(checkMonetization(CHANNEL)).rejects.toThrow("pediu menos acessos");
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(sent).not.toHaveBeenCalled();
});

it("com o servidor fora, a espera cresce até 5 minutos", () => {
  expect([1, 2, 3, 4].map(retryWait)).toEqual([5_000, 10_000, 20_000, 40_000]);
  expect(retryWait(30)).toBe(300_000);
});
