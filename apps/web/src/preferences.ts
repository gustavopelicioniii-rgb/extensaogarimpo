export interface Preferences {
  name: string;
  email: string;
  theme: "dark" | "light" | "auto";
  audioLanguage: "" | "pt" | "en";
  timeZone: string;
  numberLocale: "pt-BR" | "en-US";
}

export const PREFERENCES_KEY = "garimpo.preferences";
export const DEFAULT_PREFERENCES: Preferences = {
  name: "", email: "", theme: "light", audioLanguage: "", timeZone: "America/Sao_Paulo", numberLocale: "pt-BR",
};

export function readPreferences(): Preferences {
  try {
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? "{}") };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function applyTheme() {
  // A nova interface abre clara uma vez, preservando as demais preferências.
  // Mudanças explícitas feitas depois em Configurações continuam valendo.
  try {
    if (localStorage.getItem("garimpo.interface.v2") !== "1") {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ ...readPreferences(), theme: "light" }));
      localStorage.setItem("garimpo.interface.v2", "1");
    }
  } catch { /* O tema padrão também funciona sem armazenamento local. */ }
  document.documentElement.dataset.theme = readPreferences().theme;
}

export function savePreferences(value: Preferences) {
  localStorage.setItem(PREFERENCES_KEY, JSON.stringify(value));
  localStorage.setItem("garimpo.interface.v2", "1");
  applyTheme();
}
