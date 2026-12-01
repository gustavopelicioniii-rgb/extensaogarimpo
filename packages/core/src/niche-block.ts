/**
 * Nichos recusados pela caça diária (pedido de 01/12/2026): canais de react e de música, em qualquer idioma.
 * Decide pelo nome do canal, pela categoria "Música" do YouTube e pela parcela de títulos com cara de
 * react ou de faixa musical. A descrição sozinha não conta: canais de história citam "music by" nos créditos.
 */
export type BlockedNiche = "react" | "music";

export const BLOCKED_NICHE_LABEL: Record<BlockedNiche, string> = { react: "react", music: "música" };

/** Palavra inteira em qualquer alfabeto (o \b do JavaScript só entende letras latinas sem acento). */
const words = (body: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])`, "iu");

const REACT_WORDS = words(
  [
    "react(?:s|ing|ion|ions)?", "reage(?:m)?", "reagindo", "reaç(?:ão|ões)", "reacciona(?:ndo|mos)?", "reacci(?:ó|o)n(?:es)?",
    "reagier(?:t|e|en)", "reaktion(?:en)?", "реакци\\p{L}*", "реагиру\\p{L}*", "reazion(?:e|i)", "reagisc\\p{L}*", "reagis\\p{L}*",
  ].join("|"),
);

const MUSIC_NAME = words(
  [
    "music", "musica", "música", "musique", "musik", "музык\\p{L}*", "lo-?fi", "beats?", "songs?", "canciones", "canzoni", "lieder",
    "песни", "playlist", "jazz", "lounge", "piano", "karaoke", "remix(?:es)?", "dj", "rap", "hip ?hop", "vibes", "instrumentals?",
  ].join("|"),
);

const MUSIC_TITLE = words(
  [
    "official (?:audio|video|music video)", "lyrics?", "lyric video", "letra", "testo", "текст песни", "клип", "ft\\.?", "feat\\.?",
    "remix", "playlist", "lo-?fi", "beats?", "instrumental", "karaoke", "music", "música", "musica", "musik", "музыка", "песня", "song",
  ].join("|"),
);

/** Categoria "Music" da API do YouTube. */
const MUSIC_CATEGORY = "10";

export interface NicheBlockInput {
  channelTitle: string;
  videos: readonly { title: string; category_id?: string | null }[];
}

const share = (videos: NicheBlockInput["videos"], test: (v: NicheBlockInput["videos"][number]) => boolean) =>
  videos.length ? videos.filter(test).length / videos.length : 0;

/** Motivo da recusa, ou null quando o canal não é de um nicho bloqueado. */
export function blockedNicheReason(input: NicheBlockInput, blocked: readonly BlockedNiche[]): string | null {
  const sample = input.videos.slice(0, 50);
  if (blocked.includes("react")) {
    if (REACT_WORDS.test(input.channelTitle)) return "canal de react (nome do canal)";
    if (sample.length >= 2 && share(sample, (v) => REACT_WORDS.test(v.title)) >= 0.3) return "canal de react (títulos dos vídeos)";
  }
  if (blocked.includes("music")) {
    if (MUSIC_NAME.test(input.channelTitle)) return "canal de música (nome do canal)";
    if (sample.length >= 2 && share(sample, (v) => v.category_id === MUSIC_CATEGORY) >= 0.5) return "canal de música (categoria Música do YouTube)";
    if (sample.length >= 2 && share(sample, (v) => MUSIC_TITLE.test(v.title)) >= 0.4) return "canal de música (títulos dos vídeos)";
  }
  return null;
}
