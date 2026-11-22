import type { VideoCard } from "./api";
export interface ResearchKeyword {
  term: string;
  videos: number;
  previousVideos: number;
  views: number;
  pace: number;
  question: boolean;
  sampled?: boolean;
}
const STOP = new Set("the and for with this that from your you are was not but have into about de da do das dos para com uma um que por mais como não não na no em os as los las del una con und der die das ein eine le les des une pour".split(" "));
/** Frequência e métricas de vídeos da amostra; não estima volume de buscas. */
export function researchKeywords(videos: VideoCard[], days: number, now = Date.now()): ResearchKeyword[] {
  const terms = new Map<string, ResearchKeyword>();
  for (const video of videos) {
    const age = now - Date.parse(video.publishedAt);
    if (age < 0 || age >= days * 2 * 86400000) continue;
    const current = age < days * 86400000;
    const words = (video.title.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(w=>w.length>=2&&!STOP.has(w));
    const candidates = new Set(words.filter(w=>w.length>=3));
    for (let i=0;i<words.length-1;i++) candidates.add(`${words[i]} ${words[i+1]}`);
    if (/^(como|por que|qual|quem|quando|onde|how|what|why|when|where|who|is |are |can )/i.test(video.title)) candidates.add(video.title.slice(0,180));
    for (const term of candidates) {
      const row = terms.get(term) ?? {term,videos:0,previousVideos:0,views:0,pace:0,question:/^(como|por que|qual|quem|quando|onde|how|what|why|when|where|who|is |are |can )/i.test(video.title)&&term===video.title.slice(0,180)};
      if(current){row.videos++;row.views+=video.views??0;row.pace+=video.vph??video.vphLifetime??0;}
      else row.previousVideos++;
      terms.set(term,row);
    }
  }
  return [...terms.values()].filter(row=>row.videos>0).sort((a,b)=>b.videos-a.videos||b.views-a.views||a.term.localeCompare(b.term)).slice(0,150);
}
export function csvCell(value: unknown): string {
  const raw=String(value??"");
  return '"'+(/^[\s]*[=+@-]/.test(raw)?"'":"")+raw.replace(/"/g,'""')+'"';
}

