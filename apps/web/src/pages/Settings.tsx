import { EarningsSettings } from "./Earnings";
import { AlertsPanel } from "./Alerts";
import { useState } from "react";
import { useMeta } from "../App";
import { Icon, type IconName } from "../Icon";
import { RadarSettingsPanel } from "../Radar";
import type { Overview, RadarFeed, StudioStatus } from "@minerador/core";
import { fmt, fmtDateTime, fmtUsd, href, useApi } from "../lib";
import { DEFAULT_PREFERENCES, PREFERENCES_KEY, readPreferences, savePreferences, type Preferences } from "../preferences";
import { RulesPage } from "./Rules";
import { CreationConnections } from "../research/CreationPanel";
import { FreeAiPanel } from "../research/FreeAiPanel";

const chatgptDocs = "https://developers.openai.com/api/docs/guides/secure-mcp-tunnels";
const claudeDocs = "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp";
const garimpoMcpUrl = "https://garimpo-youtube-hazel.vercel.app/mcp";
const claudeCodeCommand = `claude mcp add --scope local --transport http garimpo-vercel ${garimpoMcpUrl} --header "Authorization: Bearer $env:GARIMPO_MCP_TOKEN"`;

interface McpSetup {
  local: boolean;
  panel: string;
  remoteUrl: string | null;
  claudeDesktop: { mcpServers: { garimpo: { command: string; args: string[]; env: Record<string, string> } } } | null;
}

function CopyCode({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState("");
  return <div className="settings-code">
    <pre>{value}</pre>
    <button className="btn" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setStatus("Copiado."); }
      catch { setStatus("Selecione o texto e copie manualmente."); }
    }}>{label}</button>
    {status && <span className="muted" role="status">{status}</span>}
  </div>;
}

function CardHead({ icon, title, detail }: { icon: IconName; title: string; detail: string }) {
  return <div className="config-card-head"><Icon name={icon} /><div><h2>{title}</h2><p>{detail}</p></div></div>;
}

function PlatformPreferences() {
  const [prefs, setPrefs] = useState(readPreferences);
  const [error, setError] = useState(false);
  const change = <K extends keyof Preferences,>(key: K, value: Preferences[K]) => {
    const next = { ...readPreferences(), [key]: value };
    try { savePreferences(next); setPrefs(next); setError(false); }
    catch { setError(true); }
  };
  return <section className="panel config-card">
    <CardHead icon="gear" title="Preferências da plataforma" detail="Personalize o painel e o idioma inicial das buscas." />
    <div className="config-pref-row">
      <span><Icon name="screen" /> Tema</span>
      <div className="config-themes" role="group" aria-label="Tema do painel">
        {([["dark", "Escuro", "moon"], ["light", "Claro", "sun"], ["auto", "Automático", "screen"]] as const).map(([mode, label, icon]) =>
          <button key={mode} type="button" className={`btn sm${prefs.theme === mode ? " primary" : ""}`} aria-pressed={prefs.theme === mode} onClick={() => change("theme", mode)}><Icon name={icon} />{label}</button>)}
      </div>
    </div>
    <label className="config-pref-row"><span><Icon name="search" /> Idioma das buscas</span>
      <select className="select" value={prefs.audioLanguage} onChange={(e) => change("audioLanguage", e.target.value as Preferences["audioLanguage"])}>
        <option value="">Todos os idiomas</option><option value="pt">Português</option><option value="en">Inglês</option>
      </select>
    </label>
    <label className="config-pref-row"><span><Icon name="clock" /> Fuso horário</span>
      <select className="select" value={prefs.timeZone} onChange={(e) => change("timeZone", e.target.value)}>
        <option value="America/Sao_Paulo">Brasília (UTC−03:00)</option><option value="">Fuso do navegador</option><option value="UTC">UTC</option>
      </select>
    </label>
    <label className="config-pref-row"><span><Icon name="trend" /> Formato de números</span>
      <select className="select" value={prefs.numberLocale} onChange={(e) => change("numberLocale", e.target.value as Preferences["numberLocale"])}>
        <option value="pt-BR">Padrão brasileiro (1.234,56)</option><option value="en-US">Padrão americano (1,234.56)</option>
      </select>
    </label>
    {error && <p role="alert">O navegador não conseguiu salvar a preferência.</p>}
  </section>;
}

function Activity() {
  const { data, error } = useApi<RadarFeed>("/api/radar");
  return <section className="panel config-card">
    <CardHead icon="bell" title="Alertas e coleta" detail="Acompanhe a varredura e acesse os destaques." />
    <div className="config-activity">
      <a href={href("/configuracoes", { secao: "alertas" })}><Icon name="clock" /><span><strong>Varredura diária</strong><small>{error ? "Status indisponível" : !data ? "Consultando status…" : data.running ? "Em andamento" : data.settings.enabled && data.scheduled ? "Ativa · faixa das 6h de Brasília" : "Agendamento inativo"}</small></span><Icon name="arrow" /></a>
      <a href={href("/videos", { aba: "radar" })}><Icon name="play" /><span><strong>Vídeos virais</strong><small>{data?.completedAt ? `Última coleta em ${fmtDateTime(data.completedAt)}` : "Recomendações da varredura diária"}</small></span><Icon name="arrow" /></a>
      <a href={href("/nichos")}><Icon name="trend" /><span><strong>Tendências de nicho</strong><small>Temas e referências para modelagem</small></span><Icon name="arrow" /></a>
    </div>
  </section>;
}

function Services() {
  const { meta } = useMeta();
  const { data } = useApi<{ openai: boolean }>("/api/production");
  const { data: studio } = useApi<StudioStatus>("/api/studio");
  const services = [
    ["YouTube", "play", meta.youtubeKey, "regras"],
    ["IA gratuita", "sparkle", meta.aiAvailable ?? meta.claudeKey, "ia"],
    ["OpenAI (IA)", "bolt", data?.openai, "ia"],
    ["Pexels (Estúdio)", "film", studio?.enabled ? studio.keys.pexels : undefined, "estudio"],
    ["Pixabay (Estúdio)", "image", studio?.enabled ? studio.keys.pixabay : undefined, "estudio"],
  ] as const;
  return <section className="panel config-card">
    <CardHead icon="link" title="Integrações" detail="Serviços e conectores disponíveis para suas análises." />
    <div className="config-services">
      {services.map(([name, icon, ready, section]) => <div className="config-service" key={name}>
        <Icon name={icon} /><strong>{name}</strong>
        <small className={ready ? "configured" : "muted"}>{ready === undefined ? "Status indisponível" : ready ? "● Chave configurada" : "Sem chave"}</small>
        <a className="btn sm" href={section === "estudio" ? href("/estudio") : href("/configuracoes", { secao: section })}>{section === "estudio" ? "Abrir Estúdio" : "Configurar"}</a>
      </div>)}
      <a className="config-service config-add" href={href("/configuracoes", { secao: "api" })}><Icon name="plus" /><strong>Conectar via MCP</strong></a>
    </div>
  </section>;
}

function DataPrivacy({ expanded = false }: { expanded?: boolean }) {
  const { meta } = useMeta();
  const [reset, setReset] = useState(false);
  return <section className="panel config-card">
    <CardHead icon="shield" title="Dados e privacidade" detail="Exporte os dados coletados e gerencie as preferências locais." />
    <div className="config-actions">
      <a className="btn sm" href="/api/channels.csv" download><Icon name="download" /> Exportar canais</a>
      <a className="btn sm" href="/api/videos.csv?days=3650&shorts=include" download><Icon name="download" /> Exportar vídeos</a>
      <a className="btn sm" href={href("/configuracoes", { secao: "seguranca" })}>Segurança</a>
    </div>
    {expanded && <>
      <p>Banco conectado: <strong>{meta.database === "postgres" ? "PostgreSQL" : "PGlite"}</strong>.</p>
      <p>Na Vercel, a senha de acesso é definida em <code>GARIMPO_WEB_PASSWORD</code>. Para trocá-la, atualize a variável no projeto e publique uma nova versão.</p>
      <button type="button" className="btn sm danger" onClick={() => {
        if (!window.confirm("Restaurar o perfil e as preferências deste navegador?")) return;
        try { localStorage.removeItem(PREFERENCES_KEY); savePreferences(DEFAULT_PREFERENCES); setReset(true); }
        catch { setReset(false); }
      }}>Restaurar preferências locais</button>
      {reset && <p role="status">Preferências locais restauradas.</p>}
    </>}
  </section>;
}

function Integrations() {
  const { data, error } = useApi<McpSetup>("/api/settings/mcp");
  const entry = data?.claudeDesktop?.mcpServers.garimpo;
  const command = entry ? [entry.command, ...entry.args].map((arg) => `"${arg}"`).join(" ") : "npm run --silent mcp";
  return <div className="settings-stack">
    <section className="panel settings-card">
      <div className="settings-card-head"><h2>MCP do Garimpo</h2><span className="pill">Somente leitura</span></div>
      <p>Permite consultar canais, vídeos, pastas, nichos e moldes de título da sua base.</p>
      <p className="muted">As consultas usam as métricas já coletadas.</p>
      {error && <p role="status" className="muted">Reinicie o servidor do Garimpo para gerar a configuração com os caminhos deste computador.</p>}
      {data && !data.local && <p className="muted">Abra o Garimpo pelo endereço local para obter a configuração deste computador.</p>}
    </section>
    <section className="panel settings-card">
      <h2>Claude Code na Vercel</h2>
      <p>Se a conexão <code>garimpo-vercel</code> já aparecer em <code>/mcp</code>, selecione-a. Para instalar, defina <code>GARIMPO_MCP_TOKEN</code> no PowerShell com o valor do <code>.env</code> do projeto e rode o comando abaixo na pasta do Garimpo.</p>
      <CopyCode value={claudeCodeCommand} label="Copiar comando do Claude Code" />
      <CopyCode value={garimpoMcpUrl} label="Copiar URL da Vercel" />
    </section>
    <div className="settings-grid">
      <section className="panel settings-card">
        <h2>ChatGPT</h2>
        <p>Pela nuvem, sem túnel: no ChatGPT, adicione um servidor MCP personalizado com a URL abaixo e autenticação <b>OAuth</b>. O ChatGPT abre uma página do Garimpo; digite a senha do painel para permitir o acesso de leitura.</p>
        <CopyCode value={garimpoMcpUrl} label="Copiar URL do MCP" />
        <details><summary>Alternativa: túnel privado para o servidor local</summary>
          <p>Crie um Secure MCP Tunnel na plataforma OpenAI com o comando abaixo e selecione o túnel no ChatGPT.</p>
          <CopyCode value={command} label="Copiar comando MCP" />
          <a className="btn" href={chatgptDocs} target="_blank" rel="noreferrer">Configurar túnel privado ↗</a>
        </details>
      </section>
      <section className="panel settings-card">
        <h2>Claude Desktop</h2>
        <p>Adicione a entrada <b>garimpo</b> a <code>mcpServers</code> em <code>claude_desktop_config.json</code> e reinicie o Claude Desktop.</p>
        {data?.claudeDesktop
          ? <CopyCode value={JSON.stringify(data.claudeDesktop, null, 2)} label="Copiar configuração do Claude" />
          : <p className="muted">Para gerar o JSON no terminal, rode <code>npm run --silent mcp -- --config</code> na pasta do projeto.</p>}
        <a className="btn" href="https://modelcontextprotocol.io/docs/develop/connect-local-servers" target="_blank" rel="noreferrer">Guia do Claude Desktop ↗</a>
      </section>
    </div>
    <section className="panel settings-card">
      <div className="settings-card-head"><h2>Claude na web e outros clientes</h2><span className="pill">{data?.remoteUrl ? "URL configurada" : "Aguardando configuração"}</span></div>
      <p>Use um endpoint HTTPS com OAuth e adicione a URL em <b>Configurações → Conectores</b> no Claude. Outros clientes que aceitam MCP via HTTP podem usar o mesmo endpoint.</p>
      {data?.remoteUrl && <CopyCode value={data.remoteUrl} label="Copiar URL do MCP" />}
      <p className="muted">Configure a URL pública e o provedor OAuth no <code>.env</code>. Depois inicie <code>npm run mcp -- --http</code> e encaminhe apenas as rotas do MCP no proxy HTTPS.</p>
      <a className="btn" href={claudeDocs} target="_blank" rel="noreferrer">Adicionar conector no Claude ↗</a>
    </section>
  </div>;
}

const TABS = [
  ["perfil", "Perfil", "user"],
  ["cobranca", "Cobrança", "card"],
  ["creditos", "Créditos de uso", "chart"],
  ["plano", "Plano de Uso", "gear"],
  ["ganhos", "Ganhos estimados", "chart"],
  ["alertas", "Preferências e alertas", "bell"],
  ["api", "Integrações e API", "code"],
  ["ia", "IA e modelos", "sparkle"],
  ["seguranca", "Segurança", "shield"],
  ["ajuda", "Ajuda", "help"],
] as const satisfies readonly [string, string, IconName][];
/** Endereços antigos continuam abrindo a aba equivalente. */
const LEGACY: Record<string, string> = { geral: "perfil", mcp: "api", regras: "plano", radar: "alertas", extensao: "api", equipe: "perfil" };
const tabLink = (id: string) => href("/configuracoes", { secao: id === "perfil" ? null : id });

function NxProfile() {
  const [draft, setDraft] = useState(readPreferences);
  const [message, setMessage] = useState("");
  const parts = draft.name.trim().split(" ").filter(Boolean);
  const first = parts[0] ?? "";
  const rest = parts.slice(1).join(" ");
  const initial = (first[0] ?? "G").toUpperCase();
  return <div className="nx-profile">
    <section className="nx-card nx-profile-card">
      <div className="nx-big-avatar" aria-hidden="true">{initial}</div>
      <h2>{draft.name.trim() || "Seu nome"}</h2>
      <small>Garimpo pessoal · dados salvos neste navegador</small>
    </section>
    <section className="nx-card nx-card-pad">
      <h2 className="nx-h2" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 18 }}><Icon name="user" /> Dados Pessoais</h2>
      <form onSubmit={(event) => {
        event.preventDefault();
        try {
          savePreferences({ ...readPreferences(), name: draft.name.trim(), email: draft.email.trim() });
          setMessage("Perfil salvo neste navegador.");
        } catch { setMessage("O navegador não conseguiu salvar o perfil."); }
      }}>
        <div className="nx-fields" style={{ columnGap: 24 }}>
          <label className="nx-field"><span>Nome</span><input autoComplete="given-name" value={first} maxLength={60} placeholder="Nome" onChange={(e) => { setDraft({ ...draft, name: `${e.target.value.trim()} ${rest}`.trim() }); setMessage(""); }} /></label>
          <label className="nx-field"><span>Sobrenome</span><input autoComplete="family-name" value={rest} maxLength={60} placeholder="Sobrenome" onChange={(e) => { setDraft({ ...draft, name: `${first} ${e.target.value}`.trim() }); setMessage(""); }} /></label>
          <label className="nx-field full"><span>Endereço de e-mail</span><input type="email" autoComplete="email" value={draft.email} maxLength={254} placeholder="Seu e-mail" onChange={(e) => { setDraft({ ...draft, email: e.target.value }); setMessage(""); }} /></label>
          <div className="nx-field full"><span>Seu acesso</span><b>Pessoal · todos os recursos liberados</b></div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 14 }}>
          <button className="nx-btn primary" type="submit">Salvar perfil</button>
          {message && <span className="nx-note" role="status">{message}</span>}
        </div>
      </form>
    </section>
  </div>;
}

function Billing() {
  const { data } = useApi<Overview>("/api/overview");
  return <div className="settings-stack">
    <section className="nx-card nx-card-pad">
      <h2 className="nx-h2">Seu plano</h2>
      <p className="nx-sub-line">O Garimpo é uma ferramenta pessoal: não há assinatura, cobrança nem faturas. Os únicos custos possíveis são das APIs que você conectar.</p>
      <div className="nx-grid-3" style={{ marginTop: 14 }}>
        <div className="nx-metric"><div className="nx-metric-label"><Icon name="sparkle" /> Custo de IA hoje</div><div className="nx-metric-value">{data ? fmtUsd(data.aiCostToday) : "—"}</div></div>
        <div className="nx-metric"><div className="nx-metric-label"><Icon name="calendar" /> Custo de IA em 30 dias</div><div className="nx-metric-value">{data ? fmtUsd(data.aiCost30d) : "—"}</div></div>
        <div className="nx-metric"><div className="nx-metric-label"><Icon name="play" /> API do YouTube</div><div className="nx-metric-value">Grátis <small>(cota diária)</small></div></div>
      </div>
    </section>
    <Services />
  </div>;
}

function UsageBar({ label, used, limit, detail }: { label: string; used: number; limit: number; detail?: string }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return <div className="nx-usage">
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><b>{label}</b><span className="num">{fmt(used)} de {fmt(limit)} · {pct}%</span></div>
    <div className="nx-usage-bar"><i className={pct >= 90 ? "bad" : pct >= 70 ? "warn" : ""} style={{ width: `${pct}%` }} /></div>
    {detail && <small className="nx-note">{detail}</small>}
  </div>;
}

function Credits() {
  const { data, error } = useApi<Overview>("/api/overview");
  const q = data?.quota;
  return <div className="settings-stack">
    {error && <p role="alert">{error}</p>}
    <section className="nx-card nx-card-pad" style={{ display: "grid", gap: 18 }}>
      <div><h2 className="nx-h2">Créditos de uso de hoje</h2><p className="nx-sub-line">Cota da API do YouTube do dia {q?.day ?? "—"} (renova à meia-noite do Pacífico).</p></div>
      {q ? <>
        <UsageBar label="Cota geral" used={q.used} limit={q.limit} detail={`${fmt(q.available)} unidades disponíveis${q.reserve ? ` · reserva de ${fmt(q.reserve)}` : ""}${q.exhausted ? " · esgotada" : ""}`} />
        {q.search && <UsageBar label="Buscas (search.list)" used={q.search.used} limit={q.search.limit} detail={`${fmt(q.search.available)} disponíveis${q.search.blockedByProvider ? " · bloqueada pelo YouTube hoje" : ""}`} />}
      </> : <p className="nx-note">Carregando…</p>}
    </section>
    <FreeAiPanel />
  </div>;
}

function Help() {
  const items = [
    ["Como a cota funciona?", "A API do YouTube dá 10.000 unidades por dia. Cada busca custa cerca de 100; atualizar canais custa poucas unidades. Veja o consumo em Créditos de uso."],
    ["O que é valor atípico (outlier)?", "Quantas vezes as views de um vídeo passaram da mediana do próprio canal. 3× quer dizer três vezes o normal."],
    ["Por que alguns números aparecem como “—”?", "O Garimpo não inventa dados: se um número ainda não foi coletado ou não existe numa fonte pública, ele fica em branco."],
    ["Como conectar a extensão?", "Instale pela Extensão do Chrome → Visão geral e escolha Site oficial ou Servidor local no menu da extensão."],
    ["Monetização e receita aparecem?", "Como estimativa. O YouTube não publica esses dados de canais de terceiros. A extensão confere anúncios nos vídeos recentes para dizer se a monetização é provável, e a faixa de ganhos usa views do mês × o RPM que você define em Ganhos estimados."],
  ] as const;
  return <section className="nx-card nx-card-pad" style={{ display: "grid", gap: 10 }}>
    <h2 className="nx-h2">Perguntas frequentes</h2>
    {items.map(([q, a]) => <details key={q} className="nx-card" style={{ padding: "10px 14px" }}><summary style={{ cursor: "pointer", fontWeight: 600 }}>{q}</summary><p className="nx-sub-line" style={{ marginTop: 8 }}>{a}</p></details>)}
    <p className="nx-note">Documentação completa no README.md da pasta do projeto.</p>
  </section>;
}

export function SettingsPage({ section }: { section: string | null }) {
  const raw = section ?? "perfil";
  const tab = (TABS.some(([id]) => id === raw) ? raw : LEGACY[raw] ?? "perfil") as (typeof TABS)[number][0];
  return <div>
    <div className="nx-page-head" style={{ alignItems: "center" }}>
      <h1 className="nx-h1">Configurações da conta</h1>
      <a className="nx-btn primary" href={tabLink("plano")}>Ver regras e limites</a>
    </div>
    <nav className="nx-settings-tabs" aria-label="Seções de configurações">
      {TABS.map(([id, label, icon]) => <a key={id} href={tabLink(id)} aria-current={tab === id ? "page" : undefined}><Icon name={icon} />{label}</a>)}
    </nav>
    {tab === "perfil" && <div className="settings-stack"><NxProfile /><PlatformPreferences /></div>}
    {tab === "cobranca" && <Billing />}
    {tab === "creditos" && <Credits />}
    {tab === "plano" && <RulesPage embedded />}
    {tab === "ganhos" && <EarningsSettings />}
    {tab === "alertas" && <div className="settings-stack"><AlertsPanel /><Activity /><RadarSettingsPanel /></div>}
    {tab === "api" && <div className="settings-stack"><CreationConnections /><Integrations /></div>}
    {tab === "ia" && <Models />}
    {tab === "seguranca" && <DataPrivacy expanded />}
    {tab === "ajuda" && <Help />}
  </div>;
}

function Models() {
  return <FreeAiPanel/>;
}

