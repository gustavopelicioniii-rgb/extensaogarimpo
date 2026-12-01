import { EXT_FEATURES, isSoonFeature, type ExtFeatureFlags, type ExtFeatureId, type VideoCard } from "@minerador/core";
import { useEffect, useState } from "react";
import { ErrorBox, hideBroken } from "../components";
import { Icon } from "../Icon";
import { api, href, useApi } from "../lib";
import { Banner, fmtShort, NxHead, Switch } from "./ui";

/* ------------------------------------------------------------ extensão: visão geral */

export function ExtensionHub() {
  const { data, error, reload } = useApi<{ features: ExtFeatureFlags; updatedAt: string | null }>("/api/ext/features");
  const [flags, setFlags] = useState<ExtFeatureFlags | null>(null);
  const [saveError, setSaveError] = useState("");
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    if (data) setFlags(data.features);
  }, [data]);

  const save = async (patch: Partial<ExtFeatureFlags>) => {
    if (!flags) return;
    const before = flags;
    setFlags({ ...flags, ...patch });
    setSaveError("");
    try {
      const res = await api<{ features: ExtFeatureFlags }>("/api/ext/features", { method: "PUT", body: { features: patch } });
      setFlags(res.features);
    } catch (e) {
      setFlags(before);
      setSaveError((e as Error).message);
    }
  };
  const list = showAll ? EXT_FEATURES : EXT_FEATURES.slice(0, 20);
  const active = flags ? EXT_FEATURES.filter((f) => !isSoonFeature(f) && flags[f.id as ExtFeatureId]).length : 0;

  return (
    <>
      <Banner
        id="extensao-instalar"
        title="Instale a extensão do Garimpo no Chrome"
        text="Selos, análises e filtros direto no YouTube. Os interruptores abaixo valem para a extensão conectada a este painel."
        actions={<a className="nx-btn white sm" href="/garimpo-extension.zip" download>Baixar extensão</a>}
      />
      <section className="nx-card nx-card-pad" style={{ marginBottom: 22 }} aria-labelledby="ext-install">
        <h2 className="nx-h2" id="ext-install" style={{ marginBottom: 8 }}>Como instalar</h2>
        <ol style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4, fontSize: 13 }}>
          <li>Baixe e extraia o ZIP (ou rode <code>npm run ext:build</code> e use <code>apps/extension/dist</code>).</li>
          <li>Abra <code>chrome://extensions</code> e ligue o <b>Modo do desenvolvedor</b>.</li>
          <li>Clique em <b>Carregar sem compactação</b> e escolha a pasta com <code>manifest.json</code>.</li>
          <li>No menu da extensão, escolha <b>Site oficial</b> ou <b>Servidor local</b> e conecte.</li>
        </ol>
      </section>

      <div className="nx-page-head">
        <div>
          <h2 className="nx-h1" style={{ fontSize: 19 }}>Recursos</h2>
          <p className="nx-sub-line">{flags ? `${active} recursos ligados` : "Carregando…"}{data?.updatedAt ? ` · salvo ${new Date(data.updatedAt).toLocaleString("pt-BR")}` : ""}</p>
        </div>
        <button
          type="button"
          className="nx-btn sm"
          disabled={!flags}
          onClick={async () => {
            const defaults = Object.fromEntries(EXT_FEATURES.map((f) => [f.id, !isSoonFeature(f) && !("defaultOff" in f && f.defaultOff)]));
            await save(defaults as Partial<ExtFeatureFlags>);
            reload();
          }}
        >
          <Icon name="refresh" /> Redefinir tudo
        </button>
      </div>
      {(error || saveError) && <ErrorBox error={error ?? saveError} />}
      <div className="nx-features">
        {list.map((f) => {
          const soon = isSoonFeature(f);
          const on = Boolean(flags?.[f.id as ExtFeatureId]);
          return (
            <article key={f.id} className="nx-feature">
              <div className="nx-feature-head">
                <h3>{f.title}</h3>
                <span className={`nx-plan${soon ? " off" : ""}`}>{soon ? "Em breve" : f.status === "painel" ? "Painel" : "Grátis"}</span>
                <Switch checked={!soon && on} disabled={soon || !flags} label={`${f.title}: ${on ? "ligado" : "desligado"}`} onChange={(v) => void save({ [f.id]: v } as Partial<ExtFeatureFlags>)} />
              </div>
              <p>{f.description}{soon && (f as { reason?: string }).reason ? <><br /><small className="nx-note">{(f as { reason?: string }).reason}</small></> : null}</p>
              <div className="nx-feature-foot">
                {"path" in f && f.path ? (
                  <a className="nx-btn sm" href={href(f.path)}><Icon name="eye" /> Visualizar Recurso</a>
                ) : "action" in f ? (
                  <a className="nx-btn sm" href={href(f.action)}><Icon name="eye" /> {soon ? "Conferir no Studio" : "Visualizar Recurso"}</a>
                ) : (
                  <a className="nx-btn sm" href="https://www.youtube.com/" target="_blank" rel="noreferrer" aria-disabled={soon}><Icon name="eye" /> Visualizar Recurso</a>
                )}
                <a className="nx-btn sm" href={href("path" in f ? f.path : "action" in f ? f.action : "/configuracoes", "path" in f || "action" in f ? undefined : { secao: "ajuda" })}><Icon name="file" /> Como usar</a>
              </div>
            </article>
          );
        })}
      </div>
      <div style={{ display: "flex", justifyContent: "center", marginTop: 16 }}>
        <button type="button" className="nx-btn" onClick={() => setShowAll(!showAll)}>{showAll ? "Ver menos recursos" : `Ver todos os ${EXT_FEATURES.length} recursos`}</button>
      </div>
    </>
  );
}

/* ------------------------------------------------------------ testador de miniaturas */

export function ThumbTester() {
  const [title, setTitle] = useState("Meu título de teste para ver como fica");
  const [channel, setChannel] = useState("Meu canal");
  const [image, setImage] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const { data } = useApi<{ items: VideoCard[] }>("/api/videos?days=30&sort=vph&limit=11");
  useEffect(() => () => {
    if (image) URL.revokeObjectURL(image);
  }, [image]);
  const others = data?.items ?? [];
  const mine: VideoCard = {
    videoId: "mine", channelId: "mine", channelTitle: channel, channelAvatarUrl: null, subs: null, title, publishedAt: new Date().toISOString(),
    durationSec: 612, isShort: false, views: 1240, outlier: null, vph: null, vphLifetime: null, thumbUrl: image, isFaceless: null, nicheName: null, titleTemplate: null,
  };
  const grid = [...others.slice(0, 4), mine, ...others.slice(4)];
  return (
    <>
      <NxHead title="Testador de Miniaturas e Títulos" sub="Veja sua capa e seu título no meio dos vídeos em alta da sua base, como numa página inicial do YouTube." />
      <div className="nx-card nx-card-pad" style={{ display: "grid", gap: 12, marginBottom: 18 }}>
        <div className="nx-fields" style={{ gap: "0 18px" }}>
          <label className="nx-field"><span>Título</span><input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="nx-field"><span>Nome do canal</span><input value={channel} maxLength={60} onChange={(e) => setChannel(e.target.value)} /></label>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <label className="nx-btn primary" style={{ position: "relative", overflow: "hidden" }}>
            <Icon name="upload" /> Escolher miniatura
            <input type="file" accept="image/*" style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) setImage(URL.createObjectURL(file));
            }} />
          </label>
          <button type="button" className="nx-btn" aria-pressed={dark} onClick={() => setDark(!dark)}><Icon name={dark ? "sun" : "moon"} /> {dark ? "Tema claro do YouTube" : "Tema escuro do YouTube"}</button>
          <span className="nx-note">A imagem fica só no seu navegador: nada é enviado.</span>
        </div>
      </div>
      <div style={{ background: dark ? "#0f0f0f" : "#ffffff", color: dark ? "#f1f1f1" : "#0f0f0f", padding: 18, borderRadius: 12, border: "1px solid var(--nx-grey-light)" }}>
        <div className="nx-videos" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", padding: 0, gap: 18 }}>
          {grid.map((v) => (
            <div key={v.videoId} className="nx-video" style={{ color: "inherit", outline: v.videoId === "mine" ? "2px dashed var(--nx-primary)" : undefined, outlineOffset: 6, borderRadius: 8 }}>
              <div className="nx-video-cover">{v.thumbUrl ? <img src={v.thumbUrl} alt="" referrerPolicy="no-referrer" onError={hideBroken} /> : <div style={{ display: "grid", placeItems: "center", height: "100%", color: "#888" }}>Sua miniatura</div>}<span className="nx-dur">10:12</span></div>
              <div className="nx-video-title" style={{ fontSize: 14, fontWeight: 600 }}>{v.title}</div>
              <div className="nx-video-meta" style={{ color: dark ? "#aaaaaa" : "#606060" }}>{v.channelTitle} · {fmtShort(v.views)} visualizações</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------ ferramentas gratuitas */

const FREE_TOOLS = [
  { title: "Títulos que rendem", text: "Os moldes de título que mais passaram do normal na sua base.", path: "/moldes", icon: "text" },
  { title: "Laboratório de Miniaturas", text: "Estude e modele capas a partir de uma referência.", path: "/thumbs", icon: "image" },
  { title: "Testador de Miniaturas e Títulos", text: "Compare sua capa e seu título com os vídeos em alta.", path: "/extensao/testador", icon: "grid" },
  { title: "Transcrição e análise de vídeo", text: "Transcreva áudio ou vídeo para estudar um roteiro.", path: "/transcricao", icon: "mic" },
  { title: "Recursos do criador", text: "Compressor de miniaturas, comentários, patrocínio, análises do Studio e calculadora de lucro.", path: "/extensao/recursos", icon: "puzzle" },
] as const;

export function FreeTools() {
  return (
    <>
      <NxHead title="Ferramentas gratuitas" sub="Tudo aqui usa só a sua base ou o seu computador: não gasta cota da API do YouTube. Análise e comparação de canais ficam em Canais." />
      <div className="nx-grid-3">
        {FREE_TOOLS.map((t) => (
          <a key={t.path} className="nx-product" href={href(t.path)} style={{ gridTemplateRows: "auto 1fr auto", color: "var(--nx-fg)" }}>
            <h3><Icon name={t.icon} /> {t.title}</h3>
            <p>{t.text}</p>
            <span className="nx-link">Abrir <Icon name="arrow" /></span>
          </a>
        ))}
      </div>
    </>
  );
}
