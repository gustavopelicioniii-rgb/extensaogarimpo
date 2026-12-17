import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

/**
 * Tela do Garimpo que o Claude (ou o ChatGPT) abre dentro da conversa (MCP Apps). Uma tela só desenha os três
 * formatos de resposta: lista de vídeos, vídeos de um canal e lista de canais.
 */
/** O endereço é a chave de cache da tela no ChatGPT: mude a versão quando a tela mudar de forma incompatível. */
export const GARIMPO_UI_URI = "ui://garimpo/painel-v3.html";
/** Domínio do app para o ChatGPT (openai/widgetDomain). O Claude ignora as chaves "openai/". */
export const GARIMPO_UI_DOMAIN = "https://garimpo-youtube-hazel.vercel.app";

/** Domínios das fotos de perfil e miniaturas do YouTube que a tela pode carregar. */
export const UI_IMAGE_DOMAINS = ["https://yt3.ggpht.com", "https://yt3.googleusercontent.com", "https://i.ytimg.com"];

let cached: string | undefined;

/**
 * Lê o pacote pronto da biblioteca da tela (sem imports) e troca o `export {...}` final por uma variável,
 * para o HTML sair num arquivo só, sem passo de build.
 */
export function appLibrary(source: string): string {
  const exportClause = /export\s*\{([^}]*)\};?\s*$/.exec(source);
  const local = exportClause?.[1]?.match(/([\w$]+) as App\b/)?.[1];
  if (!exportClause || !local) throw new Error("Biblioteca da tela do MCP em formato inesperado.");
  return `${source.slice(0, exportClause.index)}\nconst GarimpoApp = ${local};\n`;
}

export function garimpoViewHtml(): string {
  if (cached) return cached;
  const require = createRequire(import.meta.url);
  const library = appLibrary(readFileSync(require.resolve("@modelcontextprotocol/ext-apps/app-with-deps"), "utf8"));
  cached = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Garimpo</title>
<style>${CSS}</style>
</head>
<body>
<div id="raiz"><p class="muted">Consultando a base do Garimpo…</p></div>
<script type="module">
${library}
{
${VIEW}
}
</script>
</body>
</html>`;
  return cached;
}

const CSS = `
:root{color-scheme:light dark;--bg:var(--color-background-primary,transparent);--panel:var(--color-background-secondary,#f7f7f8);--card:var(--color-background-primary,#fff);--fg:var(--color-text-primary,#0d0d0d);--muted:var(--color-text-secondary,#6b6b6b);--line:var(--color-border-primary,#e5e5e5);--focus:#1f6feb;font-family:var(--font-sans,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif)}
:root[data-theme=dark]{--panel:var(--color-background-secondary,#2a2a2a);--card:var(--color-background-primary,#1f1f1f);--fg:var(--color-text-primary,#f2f2f2);--muted:var(--color-text-secondary,#a6a6a6);--line:var(--color-border-primary,#3b3b3b)}
*{box-sizing:border-box}body{margin:0;padding:2px;background:var(--bg);color:var(--fg);font-size:14px}
.muted{color:var(--muted);margin:6px 4px}
.bloco{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:10px;margin-bottom:10px}
.cab{display:flex;align-items:center;gap:10px;width:100%;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:8px 12px;font:inherit;color:inherit;cursor:pointer;text-align:left}
.cab:focus-visible{outline:2px solid var(--focus)}
.cab img{width:28px;height:28px;border-radius:50%;object-fit:cover;flex:none}
.cab .titulo{font-weight:600;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cab .extra{color:var(--muted);font-size:12px;white-space:nowrap}
.cab .seta{transition:transform .15s;color:var(--muted)}.fechado .cab .seta{transform:rotate(180deg)}
.fechado .corpo{display:none}
.voltar{background:none;border:0;color:var(--muted);font:inherit;font-size:12px;cursor:pointer;padding:2px 4px;margin-bottom:6px}
.grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:10px;margin-top:10px}
.cartao{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:10px;display:flex;flex-direction:column;gap:6px;cursor:pointer;min-width:0}
.cartao:hover{border-color:var(--muted)}
.thumb{position:relative;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:var(--line)}
.thumb img{width:100%;height:100%;object-fit:cover;display:block}
.selo{position:absolute;top:8px;left:8px;color:#fff;font-weight:700;font-size:11px;padding:3px 8px;border-radius:999px}
.s10{background:#c62a4a}.s5{background:#7b4dff}.s2{background:#1f6feb}.s1{background:#5f6368}
.dur{position:absolute;right:8px;bottom:8px;background:rgba(0,0,0,.8);color:#fff;font-size:11px;font-weight:600;padding:2px 6px;border-radius:6px}
.vt{font-weight:600;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.canal{color:var(--muted);font-size:12px;background:none;border:0;padding:0;text-align:left;cursor:pointer;font:inherit;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.canal:hover{text-decoration:underline}
.meta{color:var(--muted);font-size:12px;line-height:1.45}.meta b{color:var(--fg);font-weight:600}
.mais{width:100%;margin-top:10px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:10px;font:inherit;color:inherit;cursor:pointer}
.mais:hover{border-color:var(--muted)}.mais:disabled{opacity:.6;cursor:default}
.ctop{display:flex;gap:10px;align-items:center;min-width:0}
.ctop img{width:42px;height:42px;border-radius:50%;object-fit:cover;flex:none;background:var(--line)}
.nome{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tags{display:flex;gap:5px;flex-wrap:wrap}.tag{font-size:11px;border:1px solid var(--line);border-radius:999px;padding:2px 8px;color:var(--muted)}
.barra{height:6px;border-radius:99px;background:var(--line);overflow:hidden;margin:2px 0 6px}.barra i{display:block;height:100%;background:#2e9d5b}
.nums{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}.nums b{display:block;font-size:14px}.nums small{color:var(--muted);font-size:11px}
.oculta{visibility:hidden}
.resumo{color:var(--muted);font-size:12px;margin:8px 2px 0;line-height:1.5}.resumo b{color:var(--fg)}
.forte{color:#1a7f37;font-weight:600}.fraca{color:#9a6700;font-weight:600}
table.cmp{width:100%;border-collapse:collapse;margin-top:10px;font-size:13px;background:var(--card);border-radius:12px;overflow:hidden}
.cmp th,.cmp td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle}
.cmp th{color:var(--muted);font-weight:500;font-size:12px;white-space:nowrap}
.cmp td.c{display:flex;gap:8px;align-items:center;font-weight:600}.cmp td.c img{width:28px;height:28px;border-radius:50%;object-fit:cover}
.melhor{font-weight:700}
.estrela{position:absolute;top:6px;right:6px;background:rgba(0,0,0,.65);color:#fff;border:0;border-radius:999px;width:28px;height:28px;cursor:pointer;font-size:15px;line-height:28px;padding:0}
.estrela.on{color:#f5c518}
.acoes{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.btn{font:inherit;font-size:12px;border:1px solid var(--line);background:var(--panel);color:inherit;border-radius:8px;padding:4px 9px;cursor:pointer}
.btn:hover{border-color:var(--muted)}.btn:disabled{opacity:.6;cursor:default}
.menu{display:flex;flex-direction:column;gap:4px;border:1px solid var(--line);border-radius:10px;padding:6px;background:var(--panel);margin-top:4px}
.menu .btn{text-align:left}.menu input{font:inherit;font-size:12px;border:1px solid var(--line);border-radius:8px;padding:4px 8px;background:var(--card);color:inherit;min-width:0;flex:1}
.ok{color:#1a7f37;font-size:12px;font-weight:600}.erro{color:#c62a4a;font-size:12px}
.filtros{display:flex;gap:14px;flex-wrap:wrap;margin-top:10px;align-items:center;font-size:12px;color:var(--muted)}
.grupo{display:flex;gap:4px;align-items:center;flex-wrap:wrap}
.chip{font:inherit;font-size:12px;border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:999px;padding:3px 10px;cursor:pointer}
.chip.on{border-color:var(--fg);font-weight:600}.rolar{overflow-x:auto}
`;

const VIEW = `
const LOTE = 10, INICIAL = 6;
const compacto = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const num = (v) => v == null ? "—" : v < 1000 ? String(Math.round(v)) : compacto.format(v);
const raiz = document.getElementById("raiz");
const app = new GarimpoApp({ name: "Garimpo", version: "1.1.0" }, {}, { autoResize: true });
let entrada = {};
let pilha = [];

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v; else if (k.startsWith("on")) node.addEventListener(k.slice(2), v); else node.setAttribute(k, v);
  }
  for (const kid of kids) if (kid != null && kid !== false) node.append(kid);
  return node;
}
function foto(src, cls) {
  const img = el("img", { class: cls, alt: "", loading: "lazy" });
  img.addEventListener("error", () => img.classList.add("oculta"));
  if (src) img.src = src; else img.classList.add("oculta");
  return img;
}
function duracao(s) {
  if (s == null) return null;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(Math.floor(s % 60)).padStart(2, "0");
  return h ? h + ":" + String(m).padStart(2, "0") + ":" + r : m + ":" + r;
}
function data(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d) ? null : d.toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });
}
function idade(dias) {
  if (dias == null) return null;
  dias = Math.round(dias);
  if (dias < 60) return dias + " dias";
  if (dias < 730) return Math.round(dias / 30) + " meses";
  return Math.round(dias / 365) + " anos";
}
function selo(x) {
  if (x == null || x < 1) return null;
  const cls = x >= 10 ? "s10" : x >= 5 ? "s5" : x >= 2 ? "s2" : "s1";
  return el("span", { class: "selo " + cls }, x.toFixed(1).replace(".", ",") + "x");
}
const porHora = (v) => v < 1 ? "<1/h" : v < 1000 ? Math.round(v) + "/h" : num(v) + "/h";
const abrir = (url) => app.openLink({ url }).catch(() => {});
let pastas = null;
async function carregarPastas() {
  if (!pastas) pastas = ((await chamar("garimpo_listar_colecoes", { limit: 25 })).folders || []);
  return pastas;
}
/** Botão "Salvar na pasta" com menu das pastas e campo para criar uma nova. */
function botaoPasta(channelId) {
  const caixa = el("div", { onclick: (e) => e.stopPropagation() });
  const botao = el("button", { class: "btn", title: "Salvar este canal numa pasta do Garimpo" }, "+ Pasta");
  async function salvar(nome) {
    caixa.replaceChildren(el("span", { class: "muted" }, "Salvando…"));
    try {
      const r = await chamar("garimpo_salvar_na_pasta", { channelId, pasta: nome });
      if (r.created && pastas) pastas.push({ id: r.folder.id, name: r.folder.name });
      caixa.replaceChildren(el("span", { class: "ok" }, "✓ Salvo em " + r.folder.name));
    } catch (e) { caixa.replaceChildren(botao, el("span", { class: "erro" }, " " + (e.message || "Não salvou."))); }
  }
  botao.addEventListener("click", async () => {
    if (caixa.querySelector(".menu")) { caixa.querySelector(".menu").remove(); return; }
    botao.disabled = true;
    let lista = [];
    try { lista = await carregarPastas(); } catch { /* sem pastas: só o campo de nova pasta */ }
    botao.disabled = false;
    const nova = el("input", { placeholder: "Nova pasta", maxlength: "80" });
    const criar = el("button", { class: "btn", onclick: () => nova.value.trim() && salvar(nova.value.trim()) }, "Criar e salvar");
    nova.addEventListener("keydown", (e) => { if (e.key === "Enter" && nova.value.trim()) salvar(nova.value.trim()); });
    caixa.append(el("div", { class: "menu" }, ...lista.map((f) => el("button", { class: "btn", onclick: () => salvar(f.name) }, f.name + " (" + (f.channels ?? 0) + ")")), el("div", { class: "acoes" }, nova, criar)));
  });
  caixa.append(botao);
  return caixa;
}
function estrela(dados) {
  const b = el("button", { class: "estrela", title: "Favoritar", "aria-label": "Favoritar" }, "☆");
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (b.classList.contains("on")) return;
    b.disabled = true;
    try { await chamar("garimpo_favoritar", dados); b.classList.add("on"); b.textContent = "★"; b.title = "Nos favoritos"; }
    catch (err) { b.title = err.message || "Não favoritou."; }
    b.disabled = false;
  });
  return b;
}

/** Aceita o vídeo já resumido pelo MCP ou o formato cru do painel (VideoCard, biblioteca). */
function normal(v) {
  const m = v.metrics || {};
  const id = v.id || v.videoId;
  return { id, title: v.title, channel: v.channel || v.channelTitle, channelId: v.channelId, views: v.views ?? m.views,
    viewsPerHourMeasured: v.viewsPerHourMeasured ?? v.vph ?? m.vph, viewsPerHourLifetime: v.viewsPerHourLifetime ?? v.vphLifetime ?? m.vphLifetime,
    outlier: v.outlier ?? m.outlier, publishedAt: v.publishedAt, durationSec: v.durationSec ?? m.durationSec,
    thumbnail: v.thumbnail || v.thumbUrl, url: v.url || "https://www.youtube.com/watch?v=" + id, similarity: v.similarity };
}

function cartaoVideo(v) {
  v = normal(v);
  const ritmo = v.viewsPerHourMeasured ?? v.viewsPerHourLifetime;
  const meta = el("div", { class: "meta" },
    el("b", {}, num(v.views)), " visualizações",
    ritmo != null ? el("span", {}, " · ", el("b", {}, porHora(ritmo))) : null,
    data(v.publishedAt) ? " · " + data(v.publishedAt) : null,
    v.similarity != null ? el("span", {}, " · ", el("b", {}, Math.round(v.similarity * 100) + "%"), " parecida") : null);
  const canal = v.channel ? el("button", { class: "canal", title: "Ver vídeos de " + v.channel, onclick: (e) => { e.stopPropagation(); abrirCanal(v.channelId); } }, v.channel) : null;
  return el("article", { class: "cartao", title: v.title, onclick: () => abrir(v.url) },
    el("div", { class: "thumb" }, foto(v.thumbnail), selo(v.outlier), estrela({ kind: "video", id: v.id, title: v.title, channelId: v.channelId || undefined, channelTitle: v.channel || undefined }), duracao(v.durationSec) ? el("span", { class: "dur" }, duracao(v.durationSec)) : null),
    el("div", { class: "vt" }, v.title), canal, meta);
}

async function favoritarCanal(id, botao) {
  botao.disabled = true;
  try { await chamar("garimpo_favoritar", { kind: "channel", id }); botao.textContent = "★ Favorito"; }
  catch (e) { botao.textContent = "☆ Favoritar"; botao.title = e.message || ""; botao.disabled = false; }
}
function cartaoCanal(c) {
  const tags = el("div", { class: "tags" },
    c.niche ? el("span", { class: "tag" }, c.niche) : null,
    c.subniche ? el("span", { class: "tag" }, c.subniche) : null,
    c.faceless === true ? el("span", { class: "tag" }, "sem rosto") : null,
    c.maxOutlier30d != null && c.maxOutlier30d >= 2 ? el("span", { class: "tag" }, "outlier " + c.maxOutlier30d.toFixed(1).replace(".", ",") + "x") : null);
  return el("article", { class: "cartao", title: "Ver vídeos de " + c.title, onclick: () => abrirCanal(c.id) },
    el("div", { class: "ctop" }, foto(c.avatar), el("div", { style: "min-width:0" }, el("div", { class: "nome" }, c.title), el("div", { class: "meta" }, [c.handle, idade(c.ageDays)].filter(Boolean).join(" · ")))),
    tags,
    el("div", { class: "nums" },
      el("div", {}, el("b", {}, num(c.subscribers)), el("small", {}, "inscritos")),
      el("div", {}, el("b", {}, num(c.medianLongViews)), el("small", {}, "mediana")),
      el("div", {}, el("b", {}, c.subscriberGrowth7d == null ? "—" : "+" + num(c.subscriberGrowth7d)), el("small", {}, "7 dias"))),
    c.id ? el("div", { class: "acoes" }, botaoPasta(c.id), el("button", { class: "btn", onclick: (e) => { e.stopPropagation(); favoritarCanal(c.id, e.currentTarget); } }, "☆ Favoritar")) : null);
}

const YPP_ROTULO = { monetized: "Monetizado", eligible: "Já cumpre o YPP", likely: "Provavelmente cumpre", near: "Perto de cumprir", far: "Longe do YPP", unknown: "Sem dados" };
const usd = (v) => v == null ? "—" : "US$ " + (v >= 1000 ? num(v) : String(v).replace(".", ","));
function cartaoMonetizacao(m) {
  const horas = Math.min(1, (m.watchHours && m.watchHours.mid || 0) / 4000);
  const shorts = Math.min(1, (m.shortsViews90d || 0) / 10000000);
  const melhor = Math.max(horas, shorts);
  return el("article", { class: "cartao", title: (m.reasons || []).join("\\n"), onclick: () => abrirCanal(m.channelId) },
    el("div", { class: "ctop" }, foto(m.avatarUrl), el("div", { style: "min-width:0" }, el("div", { class: "nome" }, m.title), el("div", { class: "meta" }, [m.nicheName, m.country].filter(Boolean).join(" · ")))),
    el("div", { class: "tags" }, el("span", { class: "tag" }, YPP_ROTULO[m.status] || m.status), m.entryTier && m.status !== "monetized" ? el("span", { class: "tag" }, "nível de entrada") : null, m.partial ? el("span", { class: "tag" }, "dados parciais") : null),
    el("div", { class: "meta" }, "Requisito: " + (shorts > horas ? "Shorts " + num(m.shortsViews90d) + " / 10 mi" : "horas " + num(m.watchHours && m.watchHours.mid) + " / 4 mil")),
    el("div", { class: "barra" }, el("i", { style: "width:" + Math.round(melhor * 100) + "%" })),
    el("div", { class: "nums" },
      el("div", {}, el("b", {}, num(m.subs)), el("small", {}, "inscritos")),
      el("div", {}, el("b", {}, m.earnings ? usd(m.earnings.min) + "–" + usd(m.earnings.max).replace("US$ ", "") : "—"), el("small", {}, "por mês (est.)")),
      el("div", {}, el("b", {}, usd(m.rpm && m.rpm.min) + "–" + String(m.rpm && m.rpm.max).replace(".", ",")), el("small", {}, "RPM longos"))));
}

/** Bloco recolhível com grade e "Mostrar mais 10"; buscarMais pede mais itens ao servidor quando a lista local acaba. */
function bloco(opts) {
  let itens = opts.itens, mostrando = Math.min(INICIAL, itens.length);
  const grade = el("div", { class: "grade" });
  const mais = el("button", { class: "mais" });
  const caixa = el("section", { class: "bloco" });
  const cab = el("button", { class: "cab", "aria-expanded": "true", onclick: () => { caixa.classList.toggle("fechado"); cab.setAttribute("aria-expanded", String(!caixa.classList.contains("fechado"))); } },
    opts.foto ? foto(opts.foto) : null, el("span", { class: "titulo" }, opts.titulo), opts.extra ? el("span", { class: "extra" }, opts.extra) : null, el("span", { class: "seta" }, "⌃"));
  function desenhar() {
    grade.replaceChildren(...itens.slice(0, mostrando).map(opts.cartao));
    const resta = itens.length - mostrando;
    const podeBuscar = opts.buscarMais && !opts.esgotado;
    mais.hidden = resta <= 0 && !podeBuscar;
    mais.textContent = resta > 0 ? "Mostrar mais " + Math.min(LOTE, resta) : "Mostrar mais " + LOTE;
  }
  mais.addEventListener("click", async () => {
    if (mostrando < itens.length) { mostrando = Math.min(itens.length, mostrando + LOTE); desenhar(); return; }
    mais.disabled = true; mais.textContent = "Buscando…";
    try {
      const novos = await opts.buscarMais(itens.length + LOTE);
      if (novos.length <= itens.length) opts.esgotado = true;
      itens = novos; mostrando = Math.min(itens.length, mostrando + LOTE);
    } catch { opts.esgotado = true; }
    mais.disabled = false; desenhar();
  });
  if (!itens.length) grade.append(el("p", { class: "muted" }, opts.vazio || "Nada encontrado na base."));
  caixa.append(cab, el("div", { class: "corpo" }, opts.antes || null, grade, mais));
  desenhar();
  return caixa;
}

const LIMITE = 25;
async function chamar(name, args) {
  const r = await app.callServerTool({ name, arguments: args });
  if (r.isError) throw new Error((r.content && r.content[0] && r.content[0].text) || "Falhou.");
  return r.structuredContent || {};
}
function maisDe(tool, chave) {
  return async (quantos) => {
    if (quantos > LIMITE && (entrada.limit || 10) >= LIMITE) return [];
    entrada = { ...entrada, limit: Math.min(LIMITE, quantos) };
    return (await chamar(tool, entrada))[chave] || [];
  };
}

async function abrirCanal(id) {
  const anterior = [...raiz.childNodes];
  raiz.replaceChildren(el("p", { class: "muted" }, "Abrindo o canal…"));
  try {
    const d = await chamar("garimpo_detalhar_canal", { channelId: id });
    pilha.push(anterior);
    desenharCanal(d, true);
  } catch (e) {
    raiz.replaceChildren(...anterior);
  }
}

function desenharCanal(d, comVoltar) {
  const c = d.channel || {};
  const voltar = comVoltar ? el("button", { class: "voltar", onclick: () => raiz.replaceChildren(...pilha.pop()) }, "← Voltar") : null;
  const recentes = [...(d.recent || [])].sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
  const acoes = c.id ? el("div", { class: "acoes" }, botaoPasta(c.id), el("button", { class: "btn", onclick: (e) => favoritarCanal(c.id, e.currentTarget) }, "☆ Favoritar"), el("button", { class: "btn", onclick: () => abrir(c.url || "https://www.youtube.com/channel/" + c.id) }, "Abrir no YouTube")) : null;
  const m = d.monetization;
  const mon = m ? el("p", { class: "meta", title: (m.reasons || []).join("\\n") },
    el("b", {}, YPP_ROTULO[m.status] || m.status), " · ~" + num(m.watchHours.mid) + " h assistidas em 12 meses · RPM " + usd(m.rpm.min) + "–" + String(m.rpm.max).replace(".", ",") +
    (m.earnings ? " · " + usd(m.earnings.min) + "–" + usd(m.earnings.max).replace("US$ ", "") + "/mês (estimativa)" : "")) : null;
  raiz.replaceChildren(...[voltar,
    bloco({ titulo: (c.title || "Canal") + " · vídeos", foto: c.avatar, extra: num(c.subscribers) + " inscritos", antes: el("div", {}, acoes, mon), itens: recentes, cartao: cartaoVideo }),
    (d.highlights || []).length ? bloco({ titulo: "Destaques do canal", itens: d.highlights, cartao: cartaoVideo }) : null].filter(Boolean));
}

function desenharOportunidades(d) {
  const itens = d.items || [];
  if (!itens.length) return [el("p", { class: "muted" }, "Nenhuma oportunidade com esses filtros.")];
  return itens.map((o) => {
    const e = o.evidence || {};
    const forte = o.strength && o.strength !== "hypothesis";
    const antes = el("p", { class: "resumo" },
      el("span", { class: forte ? "forte" : "fraca" }, forte ? "Oportunidade sustentada" : "Hipótese"),
      " · confiança " + ({ low: "baixa", medium: "média", high: "alta" }[o.confidence && o.confidence.level] || "—") + " · ",
      el("b", {}, String(e.videos ?? "—")), " vídeos de ", el("b", {}, String(e.channels ?? "—")), " canais · mediana ",
      el("b", {}, num(e.medianViews)), " views · outlier mediano ", el("b", {}, e.medianOutlier != null ? e.medianOutlier.toFixed(1).replace(".", ",") + "x" : "—"),
      o.briefing && o.briefing.workingTitle ? el("span", {}, el("br"), "Título de trabalho: ", el("b", {}, o.briefing.workingTitle)) : null);
    return bloco({ titulo: o.theme, extra: o.language ? o.language.toUpperCase() : null, antes, itens: (o.references || []).map((r) => r.video || r), cartao: cartaoVideo, vazio: "Sem vídeos de referência." });
  });
}
function desenharComparacao(d) {
  const linhas = d.items || [];
  const campos = [
    ["Inscritos", (x) => x.channel.subs], ["Vídeos no período", (x) => x.publishedVideos], ["Média de views", (x) => x.averageViews],
    ["Views somadas", (x) => x.viewsOnPublishedVideos], ["Mediana (longos)", (x) => x.channel.medianViewsLong], ["Maior outlier 30d", (x) => x.channel.maxOutlier30d],
  ];
  const tabela = el("table", { class: "cmp" },
    el("tr", {}, el("th", {}, "Canal"), ...campos.map(([n]) => el("th", {}, n)), el("th", {}, "Duração média")),
    ...linhas.map((x) => el("tr", {},
      el("td", { class: "c" }, foto(x.channel.avatarUrl), x.channel.title),
      ...campos.map(([, f]) => { const v = f(x); const max = Math.max(...linhas.map((y) => f(y) ?? -1)); return el("td", { class: v != null && v === max && linhas.length > 1 ? "melhor" : null }, num(v)); }),
      el("td", {}, duracao(x.averageDurationSec) || "—"))));
  const cab = el("section", { class: "bloco" }, el("div", { class: "cab", style: "cursor:default" }, el("span", { class: "titulo" }, "Comparação · últimos " + ((d.period && d.period.days) || "") + " dias")), el("div", { class: "rolar" }, tabela),
    (d.missingIds || []).length ? el("p", { class: "resumo" }, "Fora da base: " + d.missingIds.join(", ")) : null);
  return [cab, ...linhas.map((x) => bloco({ titulo: "Destaques de " + x.channel.title, foto: x.channel.avatarUrl, itens: x.highlights || [], cartao: cartaoVideo, vazio: "Sem vídeos no período." }))];
}
function desenharBiblioteca(d) {
  const itens = d.items || [];
  const videos = itens.filter((i) => i.kind === "video");
  const canais = itens.filter((i) => i.kind === "channel").map((i) => ({ id: i.id, title: i.title, avatar: i.thumbUrl, handle: null, subscribers: i.metrics && i.metrics.subs, medianLongViews: null, subscriberGrowth7d: null, niche: (i.folders || []).map((f) => f.name || f).join(", ") || null }));
  const partes = [];
  if (videos.length || !canais.length) partes.push(bloco({ titulo: "Biblioteca · vídeos salvos", extra: d.total != null ? num(d.total) + " itens" : null, itens: videos, cartao: cartaoVideo, vazio: "Nada salvo com esse filtro." }));
  if (canais.length) partes.push(bloco({ titulo: "Biblioteca · canais salvos", itens: canais, cartao: cartaoCanal }));
  return partes;
}

/** Linha de filtros: cada clique refaz a mesma busca no servidor com o filtro trocado. */
function filtros(tool, grupos) {
  const linha = el("div", { class: "filtros" });
  for (const [rotulo, chave, opcoes, padrao] of grupos) {
    const atual = entrada[chave] ?? padrao;
    linha.append(el("div", { class: "grupo" }, rotulo + ":", ...opcoes.map(([valor, nome]) => el("button", {
      class: "chip" + (valor === atual ? " on" : ""),
      onclick: async () => {
        const novo = { ...entrada };
        if (valor == null) delete novo[chave]; else novo[chave] = valor;
        linha.replaceChildren(el("span", {}, "Atualizando…"));
        try { entrada = novo; desenhar(await chamar(tool, novo)); }
        catch (e) { linha.replaceChildren(el("span", { class: "erro" }, e.message || "Falhou.")); }
      },
    }, nome))));
  }
  return linha;
}
const FILTRO_VIDEOS = [
  ["Período", "days", [[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [365, "1 ano"]], 30],
  ["Formato", "format", [["all", "Todos"], ["long", "Longos"], ["short", "Shorts"]], "all"],
  ["Ordem", "sort", [["vph", "Ritmo"], ["outlier", "Outlier"], ["views", "Views"], ["recent", "Recentes"]], "vph"],
];
const FILTRO_CANAIS = [["Idade do canal", "maxAgeDays", [[null, "Qualquer"], [30, "Até 30 dias"], [90, "Até 90 dias"], [365, "Até 1 ano"]], null]];

function desenhar(dados) {
  if (dados.version === "thumbs.v1") {
    pilha = [];
    return raiz.replaceChildren(
      dados.reference && dados.reference.title ? bloco({ titulo: "Vídeo de referência", itens: [dados.reference], cartao: cartaoVideo }) : el("p", { class: "muted" }, "Vídeo de referência fora da base."),
      bloco({ titulo: "Miniaturas parecidas em outros canais", extra: num(dados.indexed) + " capas comparadas", itens: dados.videos || [], cartao: cartaoVideo,
        vazio: dados.note || "Nenhuma capa parecida o bastante entre os vídeos de destaque da base.", buscarMais: maisDe("garimpo_miniaturas_parecidas", "videos") }));
  }
  if (dados.version === "monetization.v1") {
    pilha = [];
    return raiz.replaceChildren(bloco({ titulo: "Monetização estimada", extra: num(dados.total) + " canais", itens: dados.items || [], cartao: cartaoMonetizacao,
      antes: el("p", { class: "muted" }, "Estimativa: horas = views × duração × retenção típica; RPM = faixa do nicho ajustada pelo país. O YouTube não publica esses números de canais alheios."),
      buscarMais: maisDe("garimpo_monetizacao", "items") }));
  }
  if (dados.version === "opportunities.v1") { pilha = []; return raiz.replaceChildren(...desenharOportunidades(dados)); }
  if (dados.source === "base-garimpo" && dados.items) { pilha = []; return raiz.replaceChildren(...desenharComparacao(dados)); }
  if (dados.source === "garimpo-local" && dados.items) { pilha = []; return raiz.replaceChildren(...desenharBiblioteca(dados)); }
  if (typeof dados.method === "string" && dados.method.startsWith("tf-idf")) { pilha = []; return raiz.replaceChildren(bloco({ titulo: "Vídeos parecidos (título e nicho)", itens: dados.items || [], cartao: cartaoVideo })); }
  const termo = entrada.query ? "“" + entrada.query + "”" : null;
  if (dados.channel) return desenharCanal(dados, false);
  const partes = [];
  if (dados.collectedAt) {
    partes.push(bloco({ titulo: "Recomendações para modelar", extra: data(dados.collectedAt), itens: dados.videos || [], cartao: cartaoVideo }));
    partes.push(bloco({ titulo: "Canais recomendados", itens: dados.channels || [], cartao: cartaoCanal }));
  } else if (dados.videos) {
    partes.push(bloco({ titulo: termo ? "Vídeos: " + termo : "Vídeos da base", extra: dados.total != null ? num(dados.total) + " no total" : null, antes: filtros("garimpo_buscar_videos", FILTRO_VIDEOS), itens: dados.videos, cartao: cartaoVideo, buscarMais: maisDe("garimpo_buscar_videos", "videos") }));
  } else if (dados.channels) {
    partes.push(bloco({ titulo: termo ? "Canais: " + termo : "Canais da base", antes: filtros("garimpo_buscar_canais", FILTRO_CANAIS), itens: dados.channels, cartao: cartaoCanal, buscarMais: maisDe("garimpo_buscar_canais", "channels") }));
  }
  pilha = [];
  raiz.replaceChildren(...partes);
}

const tema = (ctx) => { if (ctx && ctx.theme) document.documentElement.dataset.theme = ctx.theme; };
app.ontoolinput = (p) => { entrada = { ...(p.arguments || {}) }; };
app.ontoolresult = (r) => {
  if (r.isError) { raiz.replaceChildren(el("p", { class: "muted" }, (r.content && r.content[0] && r.content[0].text) || "A consulta falhou.")); return; }
  desenhar(r.structuredContent || {});
};
app.onhostcontextchanged = tema;
await app.connect();
tema(app.getHostContext());
`;
