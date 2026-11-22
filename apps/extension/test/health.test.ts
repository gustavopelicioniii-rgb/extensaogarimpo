import { afterEach, expect, test, vi } from "vitest";
import { failing, readHealth, recordAnchor } from "../src/shared/health";

afterEach(() => vi.unstubAllGlobals());

test("registra falhas dos pontos de encaixe e lista só as recentes", async () => {
  let store: Record<string, unknown> = {};
  vi.stubGlobal("chrome", { storage: { local: {
    get: async (k: string) => ({ [k]: store[k] }),
    set: async (v: Record<string, unknown>) => { store = { ...store, ...v }; },
  } } });
  const now = Date.now();
  await recordAnchor("grm-quick", false, "channel", now);
  await recordAnchor("grm-video", true, "watch", now);
  await recordAnchor("desconhecido", false, "watch", now);
  const health = await readHealth();
  expect(Object.keys(health).sort()).toEqual(["grm-quick", "grm-video"]);
  expect(failing(health, now)).toEqual(['Cartão "Análise rápida" do canal']);
  expect(failing(health, now + 8 * 86_400_000)).toEqual([]);
});
