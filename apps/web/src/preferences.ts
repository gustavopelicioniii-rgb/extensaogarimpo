export interface Preferences {
  name: string;
  email: string;
  theme: "dark" | "light" | "auto";
  audioLanguage: "" | "pt" | "en";
  timeZone: string;
  numberLocale: "pt-BR" | "en-US";
}

export const PREFERENCES_KEY = "garimpo.preferences";
const INTERFACE_KEY = "garimpo.interface";
const INTERFACE_VERSION = "3-escuro";
export const DEFAULT_PREFERENCES: Preferences = {
  name: "", email: "", theme: "dark", audioLanguage: "", timeZone: "America/Sao_Paulo", numberLocale: "pt-BR",
};

export function readPreferences(): Preferences {
  try {
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? "{}") };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function applyTheme() {
  // O painel passou a ser escuro por padrão (12/2026): abre escuro uma vez, preservando as
  // demais preferências. Quem escolher o claro depois em Configurações continua no claro.
  try {
    if (localStorage.getItem(INTERFACE_KEY) !== INTERFACE_VERSION) {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ ...readPreferences(), theme: "dark" }));
      localStorage.setItem(INTERFACE_KEY, INTERFACE_VERSION);
    }
  } catch { /* O tema padrão também funciona sem armazenamento local. */ }
  document.documentElement.dataset.theme = readPreferences().theme;
}

export function savePreferences(value: Preferences) {
  localStorage.setItem(PREFERENCES_KEY, JSON.stringify(value));
  localStorage.setItem(INTERFACE_KEY, INTERFACE_VERSION);
  applyTheme();
}
