import type { ChannelRowApi } from "@minerador/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMeta } from "./App";
import { Avatar, Gem, hideBroken, VideoTile } from "./components";
import { api, fmt, fmtC, href, ytVideo } from "./lib";

const pct = (n: number | null) => (n === null ? null : `${n >= 0 ? "+" : "−"}${Math.abs(n).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);

/** Botão "Salvar" com a lista de pastas (marcar/desmarcar) e criação de pasta nova. */
export function SaveMenu({ row, onChanged }: { row: ChannelRowApi; onChanged?: () => void }) {
  const { meta, reloadMeta } = useMeta();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [member, setMember] = useState(() => new Set(row.folders.map((f) => f.id)));
  const box = useRef<HTMLDivElement>(null);
  
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const [busy, setBusy] = useState<Set<number>>(() => new Set());
  const [failed, setFailed] = useState<string | null>(null);
  // A lista recarregada traz as pastas do servidor; enquanto algo salva, vale o que a pessoa marcou.
  useEffect(() => {
    if (!busy.size) setMember(new Set(row.folders.map((f) => f.id)));
  }, [row.folders]);
  /** Marca na hora e trava a caixa até o servidor responder (um segundo clique desfazia o primeiro). */
  const toggle = async (folderId: number) => {
    if (busy.has(folderId)) return;
    const on = member.has(folderId);
    const flip = (set: Set<number>) => {
      const next = new Set(set);
      if (on) next.delete(folderId);
      else next.add(folderId);
      return next;
    };
    setFailed(null);
    setMember(flip);
    setBusy((b) => new Set(b).add(folderId));
    try {
      if (on) await api(`/api/folders/${folderId}/channels/${row.channelId}`, { method: "DELETE" });
      else await api(`/api/folders/${folderId}/channels`, { method: "POST", body: { channelId: row.channelId } });
      reloadMeta();
      onChanged?.();
    } catch (e) {
      setMember((m) => {
        const back = new Set(m);
        if (on) back.add(folderId);
        else back.delete(folderId);
        return back;
      });
      setFailed(`Não foi possível ${on ? "tirar da pasta" : "salvar"}: ${(e as Error).message}`);
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(folderId);
        return next;
      });
    }
  };
  const create = async () => {
    const f = await api<{ id: number }>("/api/folders", { method: "POST", body: { name } });
    setName("");
    await toggle(f.id);
  };

  return (
    <div className="save" ref={box}>
      <button className={`btn sm ${member.size ? "" : "primary"}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        {member.size ? `✓ Salvo (${member.size})` : "+ Salvar"}
      </button>
      {open && (
        <div className="save-pop" role="menu">
          {meta.folders.length === 0 && <p className="muted">Nenhuma pasta ainda.</p>}
          {failed && <p className="save-error" role="alert">{failed}</p>}
          {meta.folders.map((f) => (
            <label key={f.id} className="save-item">
              <input type="checkbox" checked={member.has(f.id)} disabled={busy.has(f.id)} onChange={() => void toggle(f.id)} />
              {f.name}
              {busy.has(f.id) && <span className="muted"> · salvando…</span>}
            </label>
          ))}
          <form
            className="save-new"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void create();
            }}
          >
            <input className="input" placeholder="Nova pasta…" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nova pasta" />
            <button className="btn sm" disabled={!name.trim()}>
              Criar
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** Números da linha: inscritos (+%), vídeos, dias de vida, views em 7 d (+%), média por vídeo. */
function Stats({ r }: { r: ChannelRowApi }) {
  const subs7 = pct(r.subs7dPct);
  const views7 = pct(r.views7dPct);
  return (
    <div className="crow-stats">
      <span>
        <b className="num">{r.subsHidden ? "ocultos" : fmtC(r.subs)}</b> inscritos {subs7 && <i className={(r.subs7dPct ?? 0) >= 0 ? "up" : "down"}>{subs7}</i>}
      </span>
      <span>
        <b className="num">{fmt(r.videoCount)}</b> vídeos
      </span>
      <span title={r.ageSource === "first_video" ? "Desde o 1º vídeo" : "Desde a criação do canal"}>
        <b className="num">{r.ageDays === null ? "—" : fmt(r.ageDays)}</b> dias de vida
      </span>
      {r.viewsGrowth7d !== null && (
        <span>
          <b className="num">{fmtC(r.viewsGrowth7d)}</b> views em 7d {views7 && <i className={(r.views7dPct ?? 0) >= 0 ? "up" : "down"}>{views7}</i>}
        </span>
      )}
      <span title="Views totais ÷ vídeos">
        <b className="num gold">{fmtC(r.avgViews)}</b> média por vídeo
      </span>
    </div>
  );
}

export function ChannelRow({
  row,
  onChanged,
  actions,
  note,
  label,
}: {
  row: ChannelRowApi;
  onChanged?: () => void;
  actions?: ReactNode;
  note?: ReactNode;
  label?: ReactNode;
}) {
  return (
    <section className="crow-wrap">
      {label && <div className="crow-label">{label}</div>}
      <div className="crow panel">
        <header className="crow-head">
          <a href={href(`/canal/${row.channelId}`)} aria-label={`Abrir ${row.title}`}>
            <Avatar src={row.avatarUrl} />
          </a>
          <div className="crow-title">
            <div className="crow-line">
              <a className="crow-name" href={href(`/canal/${row.channelId}`)}>
                {row.title}
              </a>
              {row.nicheName && <span className="pill">{row.nicheName}</span>}
              {row.subniche && <span className="pill">{row.subniche}</span>}
              {row.similarCount > 0 && (
                <a className="pill ok" href={href(`/canal/${row.channelId}/parecidos`)} title="Canais parecidos na sua base">
                  +{row.similarCount} canais
                </a>
              )}
              {row.hot && <span className="pill hot">▲ Em alta</span>}
              <Gem rarity={row.rarity} />
              {row.isFaceless === false && <span className="pill bad">com rosto</span>}
              {row.folders.map((f) => (
                <a key={f.id} className="pill folder" href={href("/salvos", { folder: f.id })}>
                  ▣ {f.name}
                </a>
              ))}
            </div>
            <Stats r={row} />
            {note && <div className="crow-note">{note}</div>}
          </div>
          <div className="crow-actions">
            <SaveMenu row={row} onChanged={onChanged} />
            <a className="btn sm" href={href(`/canal/${row.channelId}/parecidos`)} title="Canais parecidos na sua base">
              Parecidos <b className="num">{row.similarCount}</b>
            </a>
            {actions}
          </div>
        </header>
        {row.videos.length > 0 ? (
          <div className="crow-videos">
            {row.videos.map((v) => (
              <VideoTile key={v.videoId} v={v} hideChannel compact />
            ))}
          </div>
        ) : (
          <p className="muted crow-empty">Sem vídeos coletados ainda.</p>
        )}
      </div>
    </section>
  );
}

/** Cabeçalho compacto do canal da base que achou outros canais. */
export function FinderHeader({ row, count }: { row: ChannelRowApi; count: number }) {
  return (
    <div className="finder panel">
      <div className="crow-line">
        <Avatar src={row.avatarUrl} />
        <a className="crow-name" href={href(`/canal/${row.channelId}`)}>
          {row.title}
        </a>
        {row.nicheName && <span className="pill">{row.nicheName}</span>}
        <span className="finder-tag">este canal da sua base</span>
        <span className="finder-count">
          <b className="num">{count}</b> {count === 1 ? "canal achado por ele" : "canais achados por ele"}
        </span>
      </div>
      <div className="finder-thumbs">
        {row.videos.map((v) => (
          <a key={v.videoId} href={ytVideo(v.videoId)} target="_blank" rel="noreferrer" title={v.title}>
            <img src={v.thumbUrl ?? ""} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />
          </a>
        ))}
      </div>
    </div>
  );
}
