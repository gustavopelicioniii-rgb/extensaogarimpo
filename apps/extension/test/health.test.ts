import { afterEach, expect, test, vi } from "vitest";
import { clearHealth, failing, readHealth, recordAnchor } from "../src/shared/health";

afterEach(() => vi.unstubAllGlobals());

test("registra falhas dos pontos de encaixe e lista só as recentes", async () => {
  let store: Record<string, unknown> = {};
  vi.stubGlobal("chrome", { storage: { local: {
    get: async (k: string[]) => Object.fromEntries(k.filter((x) => x in store).map((x) => [x, store[x]])),
    remove: async (k: string[]) => k.forEach((x) => delete store[x]),
    set: async (v: Record<string, unknown>) => { store = { ...store, ...v }; },
  } } });
  const now = Date.now();
  // Ao mesmo tempo, como acontece na página: nenhum registro pode apagar o outro.
  await Promise.all([recordAnchor("grm-quick", false, "channel", now), recordAnchor("grm-video", true, "watch", now), recordAnchor("desconhecido", false, "watch", now)]);
  const health = await readHealth();
  expect(Object.keys(health).sort()).toEqual(["grm-quick", "grm-video"]);
  expect(failing(health, now)).toEqual(['Cartão "Análise rápida" do canal']);
  expect(failing(health, now + 8 * 86_400_000)).toEqual([]);
  await clearHealth();
  expect(await readHealth()).toEqual({});
});
