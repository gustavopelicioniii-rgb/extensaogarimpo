import type { StockItem, StockSource, StudioFormat, StudioLanguage, StudioMix } from "./studio";

export const STUDIO_STYLE_IDS = ["classic","documentary","historical","biblical","top-list","explainer","stories","true-crime","horror","nature","cars","sports","technology","finance","journalism","cooking","motivational","kids"] as const;
export type StudioStyleId = (typeof STUDIO_STYLE_IDS)[number];

interface StudioStyle {
  name: string;
  description: string;
  mix: StudioMix;
  sceneSec: number;
  visual: {
    background: string;
    foreground: string;
    accent: string;
    font: "sans" | "serif" | "mono";
    variant: "classic" | "editorial" | "bold" | "minimal";
  };
  search: readonly [string, string, string];
}

function preset(
  name: string, description: string, mix: StudioMix, sceneSec: number,
  background: string, foreground: string, accent: string, font: StudioStyle["visual"]["font"],
  variant: StudioStyle["visual"]["variant"], search: StudioStyle["search"],
): StudioStyle {
  return { name, description, mix, sceneSec, visual: { background, foreground, accent, font, variant }, search };
}

export const STUDIO_STYLES: Record<StudioStyleId, StudioStyle> = {
  "classic": preset("Clássico", "Visual original do Garimpo.",
    { video: 60, image: 30, card: 10 }, 6, "#141420", "#FFFFFF", "#FFB848", "sans", "classic", ["","",""]),
  "documentary": preset("Documentário", "Imagens reais, ritmo calmo e cartelas sóbrias.",
    { video: 65, image: 25, card: 10 }, 8, "#121C25", "#F4F3EE", "#8DC9DE", "serif", "editorial", ["documental","documentary","documental"]),
  "historical": preset("Arquivo histórico", "Fotos, gravuras e filmagens de época.",
    { video: 25, image: 65, card: 10 }, 9, "#251E18", "#FFF3D7", "#E5BC7A", "serif", "editorial", ["arquivo histórico","historical archival","archivo histórico"]),
  "biblical": preset("Histórias bíblicas", "Paisagens antigas, tons dourados e cartelas serifadas.",
    { video: 20, image: 65, card: 15 }, 8, "#382315", "#FFF1D0", "#FFD18A", "serif", "editorial", ["antigo oriente","ancient levant","oriente antiguo"]),
  "top-list": preset("Top listas", "Cartelas de destaque e cortes mais curtos.",
    { video: 55, image: 20, card: 25 }, 4, "#1A1625", "#FFFFFF", "#FFE65F", "sans", "bold", ["destaques","highlights","destacados"]),
  "explainer": preset("Explicativo", "Demonstrações, detalhes visuais e termos em destaque.",
    { video: 50, image: 30, card: 20 }, 6, "#112933", "#F3FCFF", "#69E4DA", "sans", "minimal", ["demonstração","close-up demonstration","demostración"]),
  "stories": preset("Histórias e relatos", "Lugares e detalhes que acompanham a narrativa.",
    { video: 55, image: 35, card: 10 }, 7, "#291A1C", "#FFF2E9", "#FFA895", "serif", "editorial", ["ambientação","atmospheric","ambientación"]),
  "true-crime": preset("Crimes reais", "Visual investigativo, fotos e cartelas compactas.",
    { video: 20, image: 60, card: 20 }, 7, "#1D1E23", "#F7F4EF", "#FFA79C", "mono", "minimal", ["investigação documental","investigation documentary","investigación documental"]),
  "horror": preset("Terror", "Ambientes sombrios e movimento contido.",
    { video: 65, image: 25, card: 10 }, 7, "#0F0F17", "#F6EEF1", "#FA8A80", "serif", "bold", ["sombrio","eerie","sombrío"]),
  "nature": preset("Natureza e animais", "Filmagens naturais, com tempo para observar.",
    { video: 75, image: 20, card: 5 }, 8, "#16271D", "#F3FBEA", "#BBE88F", "serif", "editorial", ["vida selvagem","wildlife","vida silvestre"]),
  "cars": preset("Carros e máquinas", "Veículos, detalhes mecânicos e enquadramentos mais próximos.",
    { video: 65, image: 25, card: 10 }, 6, "#181E28", "#F6F7FA", "#FFAE66", "sans", "bold", ["automotivo","automotive","automotriz"]),
  "sports": preset("Esportes", "Atletas, modalidades e estádios em ritmo rápido.",
    { video: 65, image: 25, card: 10 }, 4, "#121F2F", "#F8FCFF", "#AFF065", "sans", "bold", ["esporte atletas","sports athletes","deporte atletas"]),
  "technology": preset("Tecnologia", "Equipamentos, circuitos e cartelas de linguagem técnica.",
    { video: 65, image: 25, card: 10 }, 5, "#0B2031", "#E9FCFF", "#6AE5FF", "mono", "minimal", ["tecnologia","technology","tecnología"]),
  "finance": preset("Finanças", "Visual sóbrio com espaço para números e termos.",
    { video: 35, image: 45, card: 20 }, 7, "#182823", "#F8FFF2", "#AEDFB8", "serif", "editorial", ["finanças economia","finance economy","finanzas economía"]),
  "journalism": preset("Jornalismo", "Locais, fatos e títulos em estilo editorial.",
    { video: 40, image: 45, card: 15 }, 6, "#292527", "#FFF8F1", "#FFC0AE", "serif", "editorial", ["reportagem","news report","reportaje"]),
  "cooking": preset("Culinária", "Ingredientes, preparo e tomadas de detalhe.",
    { video: 75, image: 20, card: 5 }, 5, "#33221B", "#FFF8EE", "#FFC884", "sans", "bold", ["cozinha preparo","cooking preparation","cocina preparación"]),
  "motivational": preset("Motivacional", "Paisagens amplas, movimento suave e frases destacadas.",
    { video: 65, image: 20, card: 15 }, 7, "#231A30", "#FAF4FF", "#DDADF6", "serif", "editorial", ["paisagem superação","scenic inspirational","paisaje inspirador"]),
  "kids": preset("Infantil", "Imagens ilustradas e cartelas coloridas de leitura fácil.",
    { video: 25, image: 55, card: 20 }, 5, "#272147", "#FFFDFC", "#FFE685", "sans", "bold", ["ilustração infantil","children illustration","ilustración infantil"]),
};

export function studioStyleDefaults(style: StudioStyleId, format: StudioFormat) {
  const preset = STUDIO_STYLES[style];
  return { mix: { ...preset.mix }, sceneSec: style === "classic" && format === "9:16" ? 4 : preset.sceneSec };
}

/** Mantém a busca da cena como segunda tentativa quando o contexto do estilo estreita demais a consulta. */
export function studioStyleQueries(style: StudioStyleId, language: StudioLanguage, query: string): string[] {
  const term = STUDIO_STYLES[style].search[language === "en-US" ? 1 : language === "es-ES" ? 2 : 0];
  const base = query.trim().slice(0, 100);
  if (!term) return base ? [base] : [];
  if (!base) return [term];
  if (base.toLocaleLowerCase(language).includes(term.toLocaleLowerCase(language))) return [base];
  const enriched = base + " " + term;
  return enriched.length <= 100 ? [enriched, base] : [base];
}

const ARCHIVE_PRIORITIES: Partial<Record<StudioStyleId, readonly StockSource[]>> = {
  documentary: ["commons", "archive"],
  historical: ["archive", "commons"],
  biblical: ["commons", "archive"],
  "true-crime": ["commons", "archive"],
  cars: ["commons", "archive"],
  sports: ["commons", "pexels", "pixabay"],
  journalism: ["commons", "archive"],
};

export function orderStudioStyleSources(style: StudioStyleId, sources: StockSource[]): StockSource[] {
  const preferred = ARCHIVE_PRIORITIES[style] ?? [];
  return [...preferred.filter((source) => sources.includes(source)), ...sources.filter((source) => !preferred.includes(source))];
}

// Arquivos abertos também pesquisam transcrições e comentários: uma ocorrência no
// texto integral não basta para um take automático de um assunto específico.
const SUBJECT_TERMS: Partial<Record<StudioStyleId, RegExp>> = {
  sports: /\b(sport\w*|esport\w*|deport\w*|athlet\w*|atlet\w*|football|futebol|futbol|soccer|stadium|estadio|penalt\w*|basket\w*|basquet\w*|tennis|tenis|volley\w*|volei\w*|rugby|baseball|swim\w*|natac\w*|cycling|cicl\w*|olympic\w*|olimp\w*|cricket|hockey|gymnast\w*|ginast\w*|boxing|boxe|marathon|maratona)\b/,
  cars: /\b(car|cars|auto\w*|vehicle\w*|veicul\w*|motor\w*|truck\w*|caminh\w*|engine\w*|maquin\w*|machin\w*|aircraft|airplane\w*|avia\w*|ford|mustang|chevrolet|porsche|ferrari)\b/,
  nature: /\b(nature|natur\w*|wildlife|animal\w*|bird\w*|ave|aves|forest\w*|florest\w*|bosque\w*|ocean\w*|lion\w*|leao|leon|tiger\w*|tigre\w*|plant\w*|landscape\w*|paisag\w*|paisaj\w*|elephant\w*|elefante\w*)\b/,
  cooking: /\b(cook\w*|food|cuisin\w*|cozinh\w*|comida|culinar\w*|cocina\w*|prepar\w*|recipe\w*|receita\w*|receta\w*|kitchen|chef|ingredient\w*|meal\w*|baking|bake\w*)\b/,
};

/** Filtro por metadados; não faz reconhecimento visual nem substitui a revisão dos takes. */
export function studioStyleMediaMatches(style: StudioStyleId, item: StockItem): boolean {
  const terms = SUBJECT_TERMS[style];
  if (!terms || (item.source !== "commons" && item.source !== "archive")) return true;
  const title = (item.title ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (style === "sports" && /\b(shooting|shot by|killed|murder\w*|police|cops|suspect\w*|assassin\w*|homicid\w*|tiroteio|release trailer|gameplay)\b/.test(title)) return false;
  return terms.test(title);
}
