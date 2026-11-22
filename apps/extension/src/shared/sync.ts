import { normalizeExtFeatures, type ExtFeatureFlags } from "@minerador/core";
import type { ApiResult } from "./messages";
import { loadSettings, saveSettings } from "./settings";

type FeaturesResponse = { features: ExtFeatureFlags; updatedAt: string | null };

const send = (method: "GET" | "PUT", body?: unknown) =>
  chrome.runtime.sendMessage({ type: "grm-api", method, path: "/api/ext/features", body }) as Promise<ApiResult<FeaturesResponse> | undefined>;

/** Liga/desliga recursos aqui e no painel conectado (o painel é a referência quando estiver no ar). */
export async function saveFeatures(patch: Partial<ExtFeatureFlags>): Promise<{ synced: boolean; error?: string }> {
  const current = await loadSettings();
  const features = normalizeExtFeatures({ ...current.features, ...patch });
  await saveSettings({ features, featuresAt: new Date().toISOString() });
  try {
    const res = await send("PUT", { features: patch });
    if (res?.ok) {
      await saveSettings({ features: normalizeExtFeatures(res.data.features), featuresAt: res.data.updatedAt ?? new Date().toISOString() });
      return { synced: true };
    }
    return { synced: false, error: res?.error ?? "Sem resposta do servidor." };
  } catch {
    return { synced: false, error: "Extensão recarregada: abra o menu de novo." };
  }
}

/** Traz os interruptores do painel quando lá estão mais novos que os daqui. */
export async function pullFeatures(): Promise<boolean> {
  try {
    const res = await send("GET");
    if (!res?.ok || !res.data.updatedAt) return false;
    const current = await loadSettings();
    if (current.featuresAt && Date.parse(current.featuresAt) >= Date.parse(res.data.updatedAt)) return false;
    await saveSettings({ features: normalizeExtFeatures(res.data.features), featuresAt: res.data.updatedAt });
    return true;
  } catch {
    return false;
  }
}
