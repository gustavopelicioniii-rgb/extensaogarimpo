import { MAX_REFERENCES, distributeReferences, type StudioMedia, type StudioProject, type StudioReference } from "@minerador/core";
import { useState } from "react";
import { ErrorBox } from "../components";
import { Icon } from "../Icon";
import type { StepProps } from "./Editor";
import { mediaSrc, probeMedia, uploadFile } from "./shared";

const ACCEPT = "video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp";
const ACCEPTED = /\.(mp4|webm|mov|jpe?g|png|webp)$/i;

/** Em qual cena cada referência está (pelo id do arquivo). */
function usage(project: StudioProject): Map<string, number[]> {
  const map = new Map<string, number[]>();
  project.scenes.forEach((s, i) => {
    if (s.kind === "card" || s.media?.source !== "upload") return;
    map.set(s.media.id, [...(map.get(s.media.id) ?? []), i + 1]);
  });
  return map;
}

/**
 * Imagens e vídeos seus, enviados antes de dividir o roteiro. Ao dividir, cada referência vai para
 * a cena com mais palavras em comum com o nome ou a descrição; as demais seguem a ordem do envio.
 */
export function ReferencesPanel({ project, update, locked, replaceCards, setReplaceCards }: Pick<StepProps, "project" | "update" | "locked"> & { replaceCards: boolean; setReplaceCards: (v: boolean) => void }) {
  const refs = project.settings.references;
  const [sending, setSending] = useState<{ done: number; total: number; part: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const used = usage(project);
  const allCards = project.settings.mix.card === 100;

  const setRefs = (fn: (current: StudioReference[]) => StudioReference[]) => update((p) => ({ settings: { ...p.settings, references: fn(p.settings.references) } }));

  async function send(list: File[]) {
    const files = list.filter((f) => ACCEPTED.test(f.name));
    const skipped = list.length - files.length;
    const room = MAX_REFERENCES - refs.length;
    if (!files.length) return setError("Envie vídeos MP4, WEBM ou MOV, ou imagens JPG, PNG ou WEBP.");
    const batch = files.slice(0, room);
    const problems: string[] = [];
    if (skipped) problems.push(`${skipped} arquivo(s) de outro formato ficaram de fora.`);
    if (files.length > room) problems.push(`O limite é de ${MAX_REFERENCES} referências por projeto: ${files.length - room} ficaram de fora.`);
    setError("");
    for (const [i, file] of batch.entries()) {
      setSending({ done: i, total: batch.length, part: 0 });
      try {
        const info = await probeMedia(file);
        const sent = await uploadFile(file, "media", (part) => setSending({ done: i, total: batch.length, part }));
        const media: StudioMedia = {
          source: "upload", id: sent.file, type: info.type, downloadUrl: null, previewUrl: null, thumbUrl: null, file: sent.file,
          width: info.width, height: info.height, durationSec: info.durationSec, author: null, authorUrl: null, pageUrl: null,
        };
        setRefs((current) => [...current, { media, name: file.name.slice(0, 200), note: "" }]);
      } catch (err) {
        problems.push(`${file.name}: ${(err as Error).message}`);
      }
    }
    setSending(null);
    if (problems.length) setError(problems.join(" "));
  }

  const busy = locked || sending !== null;
  return (
    <section className="panel pad">
      <div className="est-section-head">
        <h2><Icon name="image" /> Referências (opcional)</h2>
        <span className="muted num">{refs.length ? `${refs.length} arquivo(s) · ${refs.filter((r) => used.has(r.media.id)).length} em cenas` : "nenhuma ainda"}</span>
      </div>
      <p className="muted">
        Suba as imagens e os vídeos que você quer no vídeo. Ao dividir o roteiro, cada um vai para a cena que mais combina com o <b>nome do arquivo</b> ou com a
        descrição que você escrever (ex.: <code>praia-ao-por-do-sol.jpg</code> cai na frase que fala de praia). O que não combinar segue a ordem do envio.
      </p>

      <label
        className={`est-drop${dragging ? " over" : ""}${busy ? " disabled" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!busy) void send([...e.dataTransfer.files]);
        }}
      >
        <Icon name="upload" />
        {sending ? (
          <span className="num">Enviando {sending.done + 1} de {sending.total} · {Math.round(sending.part * 100)}%</span>
        ) : (
          <span>Arraste os arquivos aqui ou <u>clique para escolher</u> (vários de uma vez)</span>
        )}
        <input
          type="file"
          multiple
          accept={ACCEPT}
          disabled={busy}
          onChange={(e) => {
            const list = [...(e.target.files ?? [])];
            e.target.value = "";
            if (list.length) void send(list);
          }}
        />
      </label>

      {refs.length > 0 && (
        <ul className="est-refs">
          {refs.map((r, i) => {
            const src = mediaSrc(r.media);
            const scenes = used.get(r.media.id);
            return (
              <li key={r.media.id} className="est-ref">
                <div className="est-ref-thumb">
                  {r.media.type === "image" ? <img src={src ?? undefined} alt="" loading="lazy" /> : <video src={src ?? undefined} muted preload="metadata" />}
                  <span className="dur num">{r.media.type === "video" ? `${Math.round(r.media.durationSec ?? 0)} s` : "foto"}</span>
                </div>
                <span className="est-ref-name" title={r.name}>{i + 1}. {r.name}</span>
                <input
                  className="input"
                  value={r.note}
                  maxLength={300}
                  disabled={locked}
                  placeholder="o que aparece (opcional)"
                  aria-label={`Descrição da referência ${r.name}`}
                  onChange={(e) => {
                    const note = e.target.value;
                    setRefs((current) => current.map((x) => (x.media.id === r.media.id ? { ...x, note } : x)));
                  }}
                />
                <div className="est-ref-foot">
                  <span className={scenes ? "pill ok" : "muted"}>{scenes ? `cena ${scenes.join(", ")}` : "livre"}</span>
                  <button
                    className="btn ghost sm danger"
                    aria-label={`Tirar ${r.name} das referências`}
                    disabled={locked}
                    onClick={() => setRefs((current) => current.filter((x) => x.media.id !== r.media.id))}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {refs.length > 0 && (
        <label className="est-check est-ref-option">
          <input type="checkbox" checked={replaceCards || allCards} disabled={allCards} onChange={(e) => setReplaceCards(e.target.checked)} />
          Usar referências também no lugar dos cartões de texto
          {allCards && <small className="muted">(sua mistura está em 100% cartões, então sim)</small>}
        </label>
      )}
      {refs.length > 0 && <p className="est-hint">Tirar daqui não apaga das cenas em que o arquivo já está. Para liberar espaço, use "Apagar arquivos que nenhum projeto usa" no passo Gerar MP4.</p>}
      {error && <ErrorBox error={error} />}
    </section>
  );
}

/** Botão do passo Cenas: coloca as referências livres nas cenas que ainda estão sem mídia. */
export function ApplyReferences({ project, update, locked }: Pick<StepProps, "project" | "update" | "locked">) {
  const [replaceCards, setReplaceCards] = useState(project.settings.mix.card === 100);
  const [repeat, setRepeat] = useState(false);
  const [note, setNote] = useState("");
  const refs = project.settings.references;
  if (!refs.length) return null;
  const used = usage(project);
  const free = refs.filter((r) => !used.has(r.media.id)).length;
  return (
    <div className="est-inline est-ref-apply">
      <button
        className="btn"
        disabled={locked || (!free && !repeat)}
        onClick={() => {
          const result = distributeReferences(project.scenes, refs, project.settings.language, { replaceCards, repeat });
          setNote(result.used ? `${result.used} cena(s) receberam referências.` : "Nenhuma cena livre para receber referências.");
          if (result.used) update({ scenes: result.scenes });
        }}
      >
        <Icon name="image" /> Colocar minhas referências ({free} livre{free === 1 ? "" : "s"})
      </button>
      <label className="est-check"><input type="checkbox" checked={replaceCards} onChange={(e) => setReplaceCards(e.target.checked)} /> no lugar de cartões também</label>
      <label className="est-check"><input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} /> repetir quando acabarem</label>
      {note && <span className="muted" role="status">{note}</span>}
    </div>
  );
}
