import { SCENE_KINDS, STOCK_NAMES, STOCK_SOURCES, rebalanceMix, type SceneKind, type StudioMedia, type StudioMix, type StudioStatus, type TaskApi } from "@minerador/core";
import { useTasks } from "../components";

export const KIND_LABEL: Record<SceneKind, string> = { video: "Vídeo real", image: "Imagem", card: "Cartão de texto" };
export const KIND_SHORT: Record<SceneKind, string> = { video: "Vídeo", image: "Imagem", card: "Cartão" };
export const SOURCE_LABEL = { ...STOCK_NAMES, upload: "Arquivo seu" } as const;
export const KEY_LINKS = {
  pexels: "https://www.pexels.com/api/",
  pixabay: "https://pixabay.com/api/docs/",
  openai: "https://platform.openai.com/api-keys",
} as const;

/** 1:05 */
export const fmtClock = (seconds: number) => {
  const t = Math.max(0, Math.round(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};

/** "45 s", "6 min 12 s" */
export const fmtLength = (seconds: number) => {
  const t = Math.round(seconds);
  if (t < 60) return `${t} s`;
  const m = Math.floor(t / 60);
  const s = t % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
};

export const fmtBytes = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(".", ",")} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : n > 0 ? `${Math.max(1, Math.round(n / 1e3))} KB` : "0 KB";

/** Arquivo local quando já existe; senão a versão leve do banco (só para a prévia). */
export function mediaSrc(media: StudioMedia): string | null {
  if (media.file) return `/api/studio/files/${media.source === "upload" ? "uploads" : "media"}/${media.file}`;
  return media.previewUrl ?? media.thumbUrl;
}

export const fileUrl = (dir: "voice" | "uploads" | "renders" | "media", file: string) => `/api/studio/files/${dir}/${encodeURIComponent(file)}`;

/** Tarefa do Estúdio deste projeto (rodando ou na fila) e a última que terminou. */
export function useProjectTask(projectId: number): { active: TaskApi | null; last: TaskApi | null; version: number } {
  const { tasks, version } = useTasks();
  const mine = tasks.filter((t) => t.ref === `studio:${projectId}`);
  return { active: mine.find((t) => t.status === "queued" || t.status === "running") ?? null, last: mine[0] ?? null, version };
}

/** Envia um arquivo para .data/studio/uploads com andamento (vídeos podem ser grandes). */
export function uploadFile(file: File, kind: "media" | "audio", onProgress?: (p: number) => void): Promise<{ file: string; size: number; name: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `/api/studio/uploads?kind=${kind}&name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data: { file?: string; size?: number; name?: string; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* resposta vazia */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.file) resolve({ file: data.file, size: data.size ?? file.size, name: data.name ?? file.name });
      else reject(new Error(data.error ?? `Falha no envio (HTTP ${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("Falha de conexão no envio."));
    xhr.send(file);
  });
}

/** Lê dimensões e duração de um arquivo no próprio navegador antes de enviar. */
export function probeMedia(file: File): Promise<{ type: "video" | "image"; width: number; height: number; durationSec: number | null }> {
  const url = URL.createObjectURL(file);
  const done = <T,>(value: T) => {
    URL.revokeObjectURL(url);
    return value;
  };
  if (file.type.startsWith("image/")) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(done({ type: "image", width: img.naturalWidth, height: img.naturalHeight, durationSec: null }));
      img.onerror = () => reject(done(new Error("Não consegui abrir a imagem.")));
      img.src = url;
    });
  }
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => resolve(done({ type: "video", width: video.videoWidth || 1920, height: video.videoHeight || 1080, durationSec: Number.isFinite(video.duration) ? video.duration : null }));
    video.onerror = () => reject(done(new Error("O navegador não conseguiu ler este vídeo. Use MP4 (H.264) ou WEBM.")));
    video.src = url;
  });
}

export function probeAudio(file: File): Promise<number> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      if (Number.isFinite(audio.duration) && audio.duration > 0) resolve(audio.duration);
      else reject(new Error("Não consegui medir a duração do áudio."));
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("O navegador não conseguiu ler este áudio."));
    };
    audio.src = url;
  });
}

/** Barra empilhada da mistura (vídeo, imagem, cartão). */
export function MixBar({ mix, label, compact }: { mix: StudioMix; label: string; compact?: boolean }) {
  const total = mix.video + mix.image + mix.card;
  return (
    <div className={`est-mixbar${compact ? " compact" : ""}`} role="img" aria-label={`${label}: ${SCENE_KINDS.map((k) => `${KIND_SHORT[k]} ${mix[k]}%`).join(", ")}`}>
      {total === 0 ? <i className="empty" style={{ width: "100%" }} /> : SCENE_KINDS.map((k) => (mix[k] ? <i key={k} className={k} style={{ width: `${(mix[k] / total) * 100}%` }} /> : null))}
    </div>
  );
}

/** Três controles que sempre somam 100%: mexer em um reparte o resto entre os outros dois. */
export function MixControl({ mix, onChange, status, disabled }: { mix: StudioMix; onChange: (mix: StudioMix) => void; status: StudioStatus | null; disabled?: boolean }) {
  const noStock = status ? !STOCK_SOURCES.some((source) => status.keys[source]) : false;
  return (
    <div className="est-mix">
      {SCENE_KINDS.map((k) => (
        <label key={k} className={`est-mix-row ${k}`}>
          <span className="est-mix-name">
            <i className={`est-dot ${k}`} />
            {KIND_LABEL[k]}
          </span>
          <input type="range" min={0} max={100} step={5} value={mix[k]} disabled={disabled} onChange={(e) => onChange(rebalanceMix(mix, k, Number(e.target.value)))} aria-label={`${KIND_LABEL[k]}: porcentagem do vídeo`} />
          <b className="num">{mix[k]}%</b>
        </label>
      ))}
      <MixBar mix={mix} label="Mistura escolhida" />
      {noStock && mix.card < 100 && <p className="est-hint">Selecione um banco de mídia ou envie seus arquivos para preencher as cenas.</p>}
    </div>
  );
}

export function KeyPill({ on, label }: { on: boolean; label: string }) {
  return <span className={`pill ${on ? "ok" : ""}`}>{label} {on ? "ligado" : "sem chave"}</span>;
}
