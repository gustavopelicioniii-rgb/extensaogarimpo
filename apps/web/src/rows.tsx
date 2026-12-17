import type { ChannelRowApi } from "@minerador/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMeta } from "./App";
import { Avatar, Gem, hideBroken } from "./components";
import { Icon } from "./Icon";
import { api, fmt, href, ytVideo } from "./lib";
import { ageLabel } from "./nx/channel-list";
import { MetricsLine, MoodBadge, ThumbRow, type Metric } from "./nx/ChannelParts";
import { fmtShort } from "./nx/ui";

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

/** Números do cartão: inscritos, vídeos, tempo postando, views em 7 dias (+%) e média por vídeo. */
export function rowMetrics(r: ChannelRowApi): Metric[] {
  const items: Metric[] = [
    { value: r.subsHidden ? "ocultos" : fmtShort(r.subs), label: "inscritos", change: r.subsHidden ? null : r.subs7dPct, title: r.subs7dPct === null ? undefined : "Variação de inscritos em 7 dias" },
    { value: fmt(r.videoCount), label: "vídeos" },
    { value: ageLabel(r.ageDays), label: "postando", title: r.ageSource === "first_video" ? "Desde o 1º vídeo" : "Desde a criação do canal" },
  ];
  if (r.viewsGrowth7d !== null) items.push({ value: fmtShort(r.viewsGrowth7d), label: "views em 7d", change: r.views7dPct, title: "Views ganhas nos últimos 7 dias e a variação sobre o total" });
  items.push({ value: fmtShort(r.avgViews), label: "média por vídeo", title: "Views totais ÷ vídeos" });
  return items;
}

/** Cartão grande do canal: avatar, nome, nicho e selo; números grandes; fileira de miniaturas. */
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
  const channel = href(`/canal/${row.channelId}`);
  const niche = [row.nicheName, row.subniche].filter(Boolean).join(" · ");
  const extras = row.folders.length > 0 || row.isFaceless === false || note;
  return (
    <article className="gx-card" aria-label={row.title}>
      <div className="gx-card-top">
        <a className="gx-avatar" href={channel} aria-label={`Abrir ${row.title}`}>
          {row.avatarUrl ? <img src={row.avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} /> : <span />}
        </a>
        <div className="gx-card-main">
          <div className="gx-card-titleline">
            <a className="gx-card-name" href={channel}>{row.title}</a>
            {niche && <span className="gx-card-niche">{niche}</span>}
            <MoodBadge row={row} />
            <Gem rarity={row.rarity} />
            {label && <span className="gx-tag accent">{label}</span>}
          </div>
          <MetricsLine items={rowMetrics(row)} />
          {extras && (
            <div className="gx-card-extra">
              {row.isFaceless === false && <span className="gx-tag">com rosto</span>}
              {row.folders.map((f) => (
                <a key={f.id} className="gx-tag" href={href("/salvos", { folder: f.id })}><Icon name="folder" /> {f.name}</a>
              ))}
              {note && <span className="gx-card-note">{note}</span>}
            </div>
          )}
        </div>
        <div className="gx-card-actions">
          <SaveMenu row={row} onChanged={onChanged} />
          <a className="btn sm" href={href(`/canal/${row.channelId}/parecidos`)} title="Canais parecidos na sua base">
            Parecidos{row.similarCount !== null && <> <b className="num">{row.similarCount}</b></>}
          </a>
          {actions}
        </div>
      </div>
      <ThumbRow videos={row.videos} />
    </article>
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
