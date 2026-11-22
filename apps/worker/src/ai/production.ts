const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export const validProductionVideo = (id: unknown): id is string => typeof id === "string" && VIDEO_ID.test(id);
export const AUDIO_LIMIT = 25_000_000;
export const TRANSCRIPT_LIMIT = 750_000;

export class ProductionError extends Error {
  constructor(message: string, readonly status: 400 | 413 | 503 | 502 = 400) { super(message); }
}

export function createProductionClient(key: string, fetcher: typeof fetch = fetch) {
  async function request(path: string, form: FormData): Promise<unknown> {
    if (!key) throw new ProductionError("Configure OPENAI_API_KEY no .env e reinicie o Garimpo.", 503);
    let res: Response;
    try {
      res = await fetcher("https://api.openai.com/v1/" + path, {
        method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(240_000),
      });
    } catch {
      throw new ProductionError("Não foi possível concluir o pedido à OpenAI. Tente novamente.", 502);
    }
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new ProductionError("A OpenAI recusou a chave ou o acesso ao modelo.", 502);
      if (res.status === 429) throw new ProductionError("A OpenAI atingiu o limite de uso ou de saldo.", 502);
      throw new ProductionError(`A OpenAI recusou o pedido (HTTP ${res.status}).`, 502);
    }
    return res.json().catch(() => { throw new ProductionError("Resposta inválida da OpenAI.", 502); });
  }
  return {
    async thumbnail(videoId: string, brief: string) {
      if (!key) throw new ProductionError("Configure OPENAI_API_KEY no .env e reinicie o Garimpo.", 503);
      if (!validProductionVideo(videoId) || !brief.trim() || brief.length > 1200) throw new ProductionError("Escolha um vídeo e descreva sua ideia em até 1.200 caracteres.");
      let ref: Response;
      try {
        ref = await fetcher(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, { redirect: "error", signal: AbortSignal.timeout(12_000) });
      } catch {
        throw new ProductionError("Não consegui carregar a thumbnail de referência.", 502);
      }
      if (!ref.ok || !ref.headers.get("content-type")?.startsWith("image/jpeg")) throw new ProductionError("O YouTube não entregou a thumbnail de referência.", 502);
      const form = new FormData();
      form.set("model", "gpt-image-2");
      form.set("size", "1536x864");
      form.set("quality", "medium");
      form.set("output_format", "png");
      form.set("image", await ref.blob(), "reference.jpg");
      form.set("prompt", `Crie uma thumbnail original de YouTube 16:9 para a ideia abaixo. Use a referência apenas para estudar hierarquia visual, enquadramento e contraste. Troque a composição específica e os elementos distintivos. Não reproduza logos, marcas d'água, rosto identificável ou texto da referência. Priorize leitura em tamanho pequeno. Brief: ${brief.trim()}`);
      const result = await request("images/edits", form) as { data?: { b64_json?: string }[] } | null;
      const png = result?.data?.[0]?.b64_json;
      if (!png || !/^[A-Za-z0-9+/]+={0,2}$/.test(png)) throw new ProductionError("A OpenAI não devolveu a imagem.", 502);
      return { png };
    },
    async transcribe(file: File) {
      if (file.size > AUDIO_LIMIT) throw new ProductionError("O arquivo deve ter até 25 MB.", 413);
      if (!file.size || !/\.(flac|mp3|mp4|mpeg|mpga|m4a|ogg|wav|webm)$/i.test(file.name)) throw new ProductionError("Escolha um arquivo de áudio ou vídeo compatível.");
      const form = new FormData();
      form.set("file", file, file.name);
      form.set("model", "gpt-transcribe");
      const result = await request("audio/transcriptions", form) as { text?: string } | null;
      if (typeof result?.text !== "string" || !result.text.trim()) throw new ProductionError("Nenhuma fala retornada pela OpenAI.", 502);
      return { text: result.text.trim() };
    },
  };
}
