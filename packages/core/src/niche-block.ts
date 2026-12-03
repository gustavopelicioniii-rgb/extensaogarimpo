/**
 * Nichos recusados pela caça diária (pedido de 01/12/2026): canais de react, de música e (a partir de 03/12/2026) de filmes e minidramas completos, em qualquer idioma.
 * Decide pelo nome do canal, pela categoria "Música" do YouTube e pela parcela de títulos com cara de
 * react ou de faixa musical. A descrição sozinha não conta: canais de história citam "music by" nos créditos.
 */
export type BlockedNiche = "react" | "music" | "movies" | "tv";

export const BLOCKED_NICHE_LABEL: Record<BlockedNiche, string> = { react: "react", music: "música", movies: "filmes", tv: "emissoras e notícias" };

/** Recusados em toda busca filtrada (pedido de 03/12/2026: nada de emissora de TV, grande mídia ou canal de notícias). */
export const ALWAYS_BLOCKED_NICHES: readonly BlockedNiche[] = ["tv"];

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

/** Nome de canal de cinema ou de filmes ("Cinema de Ação Total", "Películas de Madrugada"); "Cinematics" não conta. */
const MOVIE_NAME = words(
  ["cine", "cinema", "filmes?", "películas?", "peliculas?", "pelis", "kino", "кино(?:зал)?", "фильмы", "minidramas?", "mini ?dramas?"].join("|"),
);

/** Título de vídeo que anuncia o filme ou o episódio inteiro (reupload ou minidrama). */
const MOVIE_TITLE = words(
  [
    "(?:filme|filmes|película|pelicula|film|movie|фильм|episódio|episodio|capítulo|capitulo) complet[oa]s?",
    "full (?:movie|film)s?", "filme dublado", "película dublada", "полный фильм", "ganzer film", "film completo", "eng dub",
  ].join("|"),
);

/** Categoria "Music" da API do YouTube. */
const MUSIC_CATEGORY = "10";

/**
 * Nome de emissora, rede de TV ou grande veículo (com "TV", "News", "Sports", "Brasil" ou "Oficial" opcionais em volta).
 * O nome precisa ser a marca, não só contê-la: "Mini Mello TV" e "Vida Animal TV" são canais comuns e passam.
 */
const TV_BRANDS = [
  "globo", "tv globo", "rede globo", "ge", "g1", "gshow", "globoplay", "globonews", "sportv", "premiere", "multishow", "gnt",
  "record", "recordtv", "record news", "r7", "sbt", "sbt news", "band", "band jornalismo", "bandsports", "redetv", "tv cultura",
  "jovem pan", "jovem pan news", "uol", "cnn", "cnn brasil", "cnn español", "espn", "tnt sports", "fox news", "fox sports", "bbc",
  "bbc news", "bbc brasil", "nbc", "nbc news", "cbs", "cbs news", "abc news", "sky news", "sky sports", "dazn", "telemundo",
  "univision", "televisa", "tv azteca", "rtp", "sic", "tvi", "rai", "zdf", "ard", "swr", "rt", "dw", "euronews", "al jazeera",
  "caz[eé] ?tv", "history", "history channel", "discovery", "discovery channel", "national geographic", "nat geo",
  "the tonight show starring jimmy fallon", "the daily show", "the late show with stephen colbert", "jimmy kimmel live",
  "late night with seth meyers", "dtv bharat", "aaj tak", "ndtv", "zee news", "abp news",
].join("|");
const TV_NAME = new RegExp(
  `^(?:${TV_BRANDS})(?:[\\s\\-–·|]+(?:tv|news|sports?|esportes?|brasil|oficial|official|jornalismo|aktuell))*$`,
  "iu",
);
/** Palavra de emissora no meio do nome ("Rede Record", "TV Globo Internacional"). */
const TV_WORDS = words(["emissora", "rede globo", "tv globo", "tv record", "rede record", "rede bandeirantes", "canal de televisão", "tv channel network"].join("|"));
/** Nome de canal de notícias. */
const NEWS_NAME = words(["news", "notícias", "noticias", "jornal", "report", "aktuell", "nachrichten", "новости", "headlines"].join("|"));
/** Categoria "News & Politics" da API do YouTube. */
const NEWS_CATEGORY = "25";

export interface NicheBlockInput {
  channelTitle: string;
  /** Inscritos, quando conhecidos (usado para reconhecer grandes veículos de notícias). */
  subs?: number | null;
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
  if (blocked.includes("movies")) {
    if (MOVIE_NAME.test(input.channelTitle) && (sample.length < 2 || share(sample, (v) => MOVIE_TITLE.test(v.title)) >= 0.2)) return "canal de filmes (nome do canal)";
    if (sample.length >= 2 && share(sample, (v) => MOVIE_TITLE.test(v.title)) >= 0.6) return "canal de filmes (títulos dos vídeos)";
  }
  if (blocked.includes("tv")) {
    const name = input.channelTitle.normalize("NFKC").replace(/\s+/g, " ").trim();
    if (TV_NAME.test(name) || TV_WORDS.test(name)) return "emissora de TV ou grande veículo (nome do canal)";
    // Notícias: a categoria sozinha não basta, porque canais de história e documentário também a usam.
    const news = share(sample, (v) => v.category_id === NEWS_CATEGORY);
    if (sample.length >= 2 && news >= 0.5 && NEWS_NAME.test(name)) return "canal de notícias (nome e categoria Notícias do YouTube)";
    if (sample.length >= 2 && news >= 0.8 && (input.subs ?? 0) >= 1_000_000) return "veículo de notícias (categoria Notícias e mais de 1 milhão de inscritos)";
  }
  return null;
}
