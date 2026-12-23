/**
 * Nichos recusados pela caça diária (pedido de 01/12/2026): canais de react, de música e (a partir de 03/12/2026) de filmes e minidramas completos, em qualquer idioma.
 * Decide pelo nome do canal, pela categoria "Música" do YouTube e pela parcela de títulos com cara de
 * react ou de faixa musical. A descrição sozinha não conta: canais de história citam "music by" nos créditos.
 */
export type BlockedNiche = "react" | "music" | "movies" | "tv" | "drama";

export const BLOCKED_NICHE_LABEL: Record<BlockedNiche, string> = { react: "react", music: "música", movies: "filmes", tv: "emissoras e notícias", drama: "novelas e dramas narrados" };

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
  [
    "cine", "cine(?!mat)\\p{L}+", "ciné\\p{L}*", "cinema", "filmes?", "películas?", "peliculas?", "pelis", "kino\\p{L}*", "кино\\p{L}*", "фильмы",
    "minidramas?", "mini ?dramas?", "movies?", "\\p{L}*movies?\\p{L}*", "pel[ií]",
  ].join("|"),
);

/** Nome que já diz o gênero de filme ("DRACO - Filmes de Ação", "Películas de Terror"). */
const MOVIE_GENRE_NAME = words("(?:filmes|películas|peliculas|movies|films|фильмы) (?:de |d['’])?(?:ação|acao|acción|accion|amor|terror|suspense|suspenso|comédia|comedia|romance|romântic\\p{L}*|action|horror|azione)");

/** Título de vídeo que anuncia o filme ou o episódio inteiro (reupload ou minidrama). */
const MOVIE_TITLE = words(
  [
    "(?:filme|filmes|película|pelicula|film|movie|фильм|episódio|episodio|capítulo|capitulo) complet[oa]s?",
    "full (?:movie|film)s?", "filme dublado", "película dublada", "полный фильм", "ganzer film", "film completo", "eng dub",
    "full (?:\\p{L}+ ){1,2}movies?", "translated (?:full )?(?:film|movie)", "film (?:d['’]|di )\\p{L}+(?: [&e] \\p{L}+)* complet[oa]",
    "complet[oa] (?:em|en|in) (?:português|español|espanol|italiano)", "(?:filme|film|película|pelicula)s? (?:para|de) (?:família|familia|acción|accion|terror|aventuras|amor)",
    "(?:esta|una|this) (?:película|pelicula|movie)", "(?:filme|película|pelicula)s? (?:em|en) (?:português|español)", "doblad[oa] (?:en|al) español",
    "(?:audio|español) latino", "películas gratis", "spaghetti western", "смотреть (?:фильм|онлайн)\\p{L}*", "(?:комедия|мелодрама|боевик|фильм) 20\\d\\d",
    "сериал", "melodrama", "мелодрам\\p{L}*", "(?:basad[oa]|baseado) en hechos reales", "novela complet[oa]", "telenovela",
    "(?:19|20)\\d\\d\\) (?:\\| )?(?:4k|hd|in stunning 4k)", "filmes? (?:romântico|romantico|de ação|de acao|de terror|de suspense|de comédia)", "(?:este|esse|um|o) filme",
    "dublad[oa]s? em português", "comedia mexicana", "(?:ceo|billionaire) (?:husband|wife|brothers?|boss|daddy)", "wedding night", "first love", "classic (?:\\p{L}+ )?movie", "(?:western|kung fu) classic", "(?:drama|action|horror) thriller",


  ].join("|"),
);

/**
 * Novelas e dramas narrados (pedido de 10/12/2026: esse formato vem sendo desmonetizado). Nome de canal de novela
 * ou título no molde "Ela riu dele… sem saber que ele era o dono" / "Mi hijo me susurró…", em vários idiomas.
 */
const DRAMA_NAME = words(
  [
    "novelas?", "telenovelas?", "novelinhas?", "dramas?", "драм\\p{L}*", "дорам\\p{L}*", "historias que sientes", "relatos? emotivos?",
    "hist[óo]rias? (?:que|da vida|de vida|reais|realistas|do|de|del)", "segred(?:o|os) d[oe]", "segreti di famiglia", "destin(?:o|os|i)",
    "свекров\\p{L}*", "судьб\\p{L}*", "geschichten",
  ].join("|"),
);
export const DRAMA_TITLE = words(
  [
    "sem saber (?:que|quem|o que)", "sin saber (?:que|quien|qu[eé])", "senza sapere (?:che|chi|cosa)", "ohne zu wissen", "ahnte nicht",
    "n[ãa]o imaginava", "sin imaginar", "ignorava (?:que|quem)", "ignoraba (?:que|quien)", "non sapeva (?:che|chi)",
    "susurr(?:ó|o)", "sussurr(?:ou|ó|o)", "fl[üu]sterte", "sussurr(?:ò|o)", "прошептал\\p{L}*",
    "(?:ceo|bilionári[oa]|milionári[oa]|millonari[oa]|miliardari[oa]|billionaire|millionaire) (?:foi|fue|era|was|se |riu|ri[oó]|humilhad)",
    "fazendeir[oa]", "granjero", "ranchero", "herança", "testamento", "herencia", "sogra", "suegra", "madrasta", "schwiegermutter", "milliardär",
    "(?:ceo|billionaire|alpha) (?:husband|wife|brothers?|boss|daddy)", "(?:dominant|cold|ruthless) ceo", "heartthrob", "scheidung", "divórcio", "divorcio", "divorzio", "divorce", "mendigo", "faxineira", "empregada", "humilhad[oa] (?:por|na|no|em)", "humillad[oa] (?:por|en)", "foi expuls[oa]", "fue expulsad[oa]", "mi hanno cacciat[oa]",
    "(?:o|a|um|uma|ao|do|da|el|la|un|una|al|del|il|lo|un|del) (?:multi)?(?:milion[áa]ri[oa]|bilion[áa]ri[oa]|millonari[oa]|milionari[oa])", "magnata", "magnate",
    "herdeir[oa]", "hereder[oa]", "eredit\\p{L}*", "nora", "nuera", "nuora", "sogro", "suegro", "suocer[oa]", "schwiegertochter",
    "(?:meu|minha|mi|mio|mia) (?:marido|marito|moglie|esposo|esposa|mulher|ex|prometid[oa]|noiv[oa])",
    "my (?:husband|wife|mother-in-law|ex)", "mein (?:mann|exmann)", "meine (?:frau|schwiegermutter)",
    "pai solteiro", "m[ãa]e solteira", "padre soltero", "madre soltera", "single (?:dad|mom|father|mother)", "amante", "love affair",
    "hacendad[oa]", "hacienda", "peón", "patrón", "patroa", "vaquero",
    "humilh\\p{L}+", "humill\\p{L}+", "umili\\p{L}+", "humiliated", "expuls\\p{L}+", "echaron", "cacci[òo]", "riram", "rieron", "ridevano",
    "муж\\p{L}*", "свекров\\p{L}*", "золовк\\p{L}*", "невестк\\p{L}*", "любовниц\\p{L}*", "жених\\p{L}*", "свадьб\\p{L}*", "выгнал\\p{L}*", "предал\\p{L}*",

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
  "late night with seth meyers", "news18", "dtv bharat", "aaj tak", "ndtv", "zee news", "abp news",
].join("|");
const TV_NAME = new RegExp(
  `^(?:${TV_BRANDS})(?:[\\s\\-–·|]+(?:tv|news\\d*|sports?|esportes?|brasil|oficial|official|jornalismo|aktuell))*$`,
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
    if (MOVIE_GENRE_NAME.test(input.channelTitle)) return "canal de filmes (nome do canal)";
    if (MOVIE_NAME.test(input.channelTitle) && (sample.length < 2 || share(sample, (v) => MOVIE_TITLE.test(v.title) || DRAMA_TITLE.test(v.title)) >= 0.2)) return "canal de filmes (nome do canal)";
    if (sample.length >= 2 && share(sample, (v) => MOVIE_TITLE.test(v.title)) >= 0.6) return "canal de filmes (títulos dos vídeos)";
  }
  if (blocked.includes("drama")) {
    if (DRAMA_NAME.test(input.channelTitle) && (sample.length < 2 || share(sample, (v) => DRAMA_TITLE.test(v.title)) >= 0.1)) return "canal de novelas e dramas (nome do canal)";
    const dramaHits = sample.filter((v) => DRAMA_TITLE.test(v.title)).length;
    if (sample.length >= 3 && dramaHits >= 3 && dramaHits / sample.length >= 0.25) return "canal de novelas e dramas (títulos dos vídeos)";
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
