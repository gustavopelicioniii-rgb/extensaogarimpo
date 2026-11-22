import { EXT_FEATURES, isSoonFeature, type ExtFeatureFlags, type ExtFeatureId, type Overview, type VideoCard } from "@minerador/core";
import { useEffect, useState } from "react";
import { ErrorBox, hideBroken } from "../components";
import { Icon } from "../Icon";
import { api, fmt, href, useApi } from "../lib";
import { Banner, fmtShort, fmtTimes, Meter, NxHead, Switch } from "./ui";

/* ------------------------------------------------------------ painel de controle */

export function Dashboard() {
  const { data } = useApi<Overview>("/api/overview");
  const top = data?.newChannels.slice(0, 3) ?? [];
  return (
    <>
      <h1 className="nx-h1" style={{ marginBottom: 18 }}>Descubra as ferramentas do seu Garimpo</h1>
      <div className="nx-grid-3">
        <article className="nx-product">
          <h3><Icon name="target" /> Localizador de Nicho</h3>
          <p>Encontre facilmente nichos em expansão.</p>
          <div className="nx-product-preview" aria-hidden="true">
            {top.length ? top.map((c) => (
              <div key={c.channelId} className="nx-list-item" style={{ background: "var(--nx-card)" }}>
                <img className="nx-thumb-sq" style={{ width: 36, height: 36, borderRadius: 99 }} src={c.avatarUrl ?? ""} alt="" referrerPolicy="no-referrer" onError={hideBroken} />
                <div className="nx-list-main"><b>{c.title}</b><small>{fmtShort(c.subs)} inscritos · {c.ageDays === null ? "—" : `${fmt(c.ageDays)} dias`}</small></div>
                <div className="nx-outlier">{fmtTimes(c.maxOutlier30d)}<Meter value={c.maxOutlier30d} /></div>
              </div>
            )) : <p className="nx-note">Os canais novos que crescem aparecem aqui depois da primeira coleta.</p>}
          </div>
          <ul className="nx-checks">
            <li><span><b>Banco de dados com {data ? fmt(data.counts.channels) : "—"} canais</b><small>Sua base, atualizada pelas coletas e pela extensão.</small></span></li>
            <li><span><b>Recomendações e decks de nicho</b><small>Grupos de canais com evidências, outliers e capas que renderam.</small></span></li>
          </ul>
          <a className="nx-btn primary" href={href("/nicho")}>Abrir Localizador de Nicho <Icon name="arrow" /></a>
        </article>

        <article className="nx-product">
          <h3><Icon name="puzzle" /> Extensão do Chrome</h3>
          <p>Automatize seus fluxos de trabalho e pesquisas.</p>
          <div className="nx-product-preview" aria-hidden="true">
            <div className="nx-tabs" style={{ fontSize: 12 }}><button aria-selected="false">Início</button><button aria-selected="false">Vídeos</button><button aria-selected="false">Shorts</button><button aria-selected="true">Canais semelhantes</button></div>
            <div className="nx-metrics" style={{ padding: 0, gridTemplateColumns: "repeat(2, minmax(0,1fr))" }}>
              <div className="nx-metric"><div className="nx-metric-label"><Icon name="eye" /> Média por vídeo</div><div className="nx-metric-value">{data?.top[0] ? fmtShort(data.top[0].views) : "—"}</div></div>
              <div className="nx-metric"><div className="nx-metric-label"><Icon name="target" /> Valor atípico</div><div className="nx-metric-value">{fmtTimes(data?.top[0]?.outlier)}</div></div>
            </div>
          </div>
          <ul className="nx-checks">
            <li><span><b>Mais de 40 recursos no YouTube</b><small>Selos de outlier, análise de canal e vídeo, filtros e transcrição.</small></span></li>
            <li><span><b>Liga e desliga cada recurso</b><small>A mesma lista no painel e no menu da extensão.</small></span></li>
          </ul>
          <a className="nx-btn primary" href={href("/extensao")}>Abrir extensão <Icon name="arrow" /></a>
        </article>

        <article className="nx-product">
          <h3><Icon name="film" /> Estúdio de vídeo</h3>
          <p>Do roteiro ao MP4 sem rosto, no seu computador.</p>
          <div className="nx-product-preview" aria-hidden="true" style={{ placeItems: "center" }}>
            <div style={{ display: "grid", gap: 8, width: "100%" }}>
              {["Roteiro", "Cenas e mídia", "Narração grátis", "Prévia", "Gerar MP4"].map((s, i) => (
                <div key={s} className="nx-list-item" style={{ background: "var(--nx-card)", padding: "6px 10px" }}><b className="num" style={{ color: "var(--nx-primary)" }}>{i + 1}</b> {s}</div>
              ))}
            </div>
          </div>
          <ul className="nx-checks">
            <li><span><b>Mídia licenciada ou sua</b><small>Pixabay, Wikimedia, Internet Archive e seus arquivos.</small></span></li>
            <li><span><b>Voz grátis no seu PC</b><small>Piper, com vozes de uso comercial liberado.</small></span></li>
          </ul>
          <a className="nx-btn primary" href={href("/estudio")}>Abrir Estúdio <Icon name="arrow" /></a>
        </article>
      </div>

      <section className="nx-card" style={{ marginTop: 20 }} aria-labelledby="dash-top">
        <div className="nx-card-head">
          <h2 className="nx-h2" id="dash-top">Os vídeos de hoje que mais passaram do normal</h2>
          <a className="nx-link" href={href("/videos")}>Ver em alta <Icon name="arrow" /></a>
        </div>
        <div className="nx-videos">
          {(data?.top ?? []).slice(0, 5).map((v) => (
            <a key={v.videoId} className="nx-video" href={`https://www.youtube.com/watch?v=${v.videoId}`} target="_blank" rel="noreferrer">
              <div className="nx-video-cover">{v.thumbUrl && <img src={v.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />}{v.outlier ? <span className="nx-badge hot">{fmtTimes(v.outlier)}</span> : null}</div>
              <div className="nx-video-title">{v.title}</div>
              <div className="nx-video-meta">{v.channelTitle} · {fmtShort(v.views)} views</div>
            </a>
          ))}
          {data && !data.top.length && <p className="nx-note">Rode uma atualização da base para ver os destaques do dia.</p>}
        </div>
      </section>
    </>
  );
}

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
  { title: "Testador de Miniaturas e Títulos", text: "Compare sua capa com os vídeos em alta.", path: "/extensao/testador", icon: "grid" },
  { title: "Transcrição de vídeo", text: "Transcreva áudio ou vídeo para estudar um roteiro.", path: "/transcricao", icon: "mic" },
  { title: "Títulos que rendem", text: "Os moldes de título que mais passaram do normal.", path: "/moldes", icon: "text" },
  { title: "Comparar canais", text: "Coloque canais lado a lado com os números da base.", path: "/comparar-canais", icon: "layers" },
  { title: "Análise de Canal", text: "Métricas, crescimento e vídeos de qualquer canal.", path: "/analise", icon: "chart" },
  { title: "Estúdio de vídeo", text: "Roteiro, cenas, voz grátis e MP4.", path: "/estudio", icon: "film" },
] as const;

export function FreeTools() {
  return (
    <>
      <NxHead title="Ferramentas gratuitas" sub="Tudo aqui usa só a sua base ou o seu computador: não gasta cota da API do YouTube." />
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
