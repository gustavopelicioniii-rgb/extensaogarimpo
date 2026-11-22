import { useEffect, useRef, useState } from "react";
import { findDisclosures, formatTimestamp, readTimestamp, suggestAdBreaks } from "@minerador/core";
import { href, type Route } from "../lib";
import { NxHead } from "./ui";
import { compressThumbnail } from "./thumb-compress";
import { moneyCents, readStudioReport } from "./studio-report";
import "./creator-tools.css";

const STUDIO = "https://studio.youtube.com/";
const SECTIONS = [
  ["compressor", "Compressor de miniaturas"],
  ["comentarios", "Comentários no YouTube"],
  ["video", "Ferramentas do vídeo"],
  ["patrocinio", "Divulgações de patrocínio"],
  ["analises", "Análises do Studio"],
  ["lucro", "Calculadora de lucro"],
  ["monetizacao", "Monetização no Studio"],
  ["anuncios", "Pausas de anúncios"],
  ["upload", "Revisão de upload"],
] as const;

export function CreatorTools({route}: {route: Route}) {
  const page = route.params.get("f") ?? "compressor";
  const current = SECTIONS.find(([id]) => id === page) ?? SECTIONS[0];
  const videos = /^[\w-]{11}$/.test(route.params.get("video") ?? "") ? route.params.get("video")! : "";
  return <>
    <NxHead title={current[1]} />
    <nav className="creator-tabs" aria-label="Ferramentas da extensão">
      {SECTIONS.map(([id, title]) => <a key={id} className="nx-btn sm" aria-current={current[0] === id ? "page" : undefined} href={href("/extensao/recursos", {f:id,video:videos})}>{title}</a>)}
    </nav>
    {current[0] === "compressor" && <Compressor />}
    {current[0] === "comentarios" && <section className="nx-card nx-card-pad creator-card"><p>Abra um vídeo no YouTube, role até os comentários e use a ferramenta <b>Comentários</b> do Garimpo. Você pode buscar palavras, separar perguntas, copiar vários itens, rever sinais de sentimento e abrir o comentário original.</p><a className="nx-btn primary" href={videos?`https://www.youtube.com/watch?v=${videos}`:"https://www.youtube.com/"} target="_blank" rel="noreferrer">Abrir YouTube</a></section>}
    {current[0] === "video" && <section className="nx-card nx-card-pad creator-card">
      <p>Com a extensão atualizada, abra um vídeo no YouTube e encontre os controles no cartão do Garimpo, ao lado do player.</p>
      <ul><li><b>Cartão PNG</b> salva métricas com título e canal.</li><li><b>Desempenho PNG</b> exporta apenas as métricas.</li><li><b>Linha do tempo</b> permite avançar, voltar e copiar o trecho atual.</li><li><b>Canal salvo</b> aparece nas capas assim que a extensão identifica um canal guardado na Biblioteca ou em uma pasta.</li></ul>
      <a className="nx-btn primary" href={videos?`https://www.youtube.com/watch?v=${videos}`:"https://www.youtube.com/"} target="_blank" rel="noreferrer">Abrir YouTube</a>
    </section>}
    {current[0] === "patrocinio" && <Sponsorship />}
    {current[0] === "analises" && <Analytics />}
    {current[0] === "lucro" && <Profit />}
    {current[0] === "monetizacao" && <Monetization key={videos} seed={videos} />}
    {current[0] === "anuncios" && <AdPlanner seed={videos} />}
    {current[0] === "upload" && <UploadReview />}
  </>;
}

const kb = (size: number) => `${(size / 1000).toLocaleString("pt-BR",{maximumFractionDigits:1})} kB`;
const errorText = (error: unknown) => error instanceof Error ? error.message : "Não foi possível concluir a operação.";
function Compressor() {
  const [result,setResult] = useState<{url:string;before:number;after:number;width:number;height:number;extension:string}|null>(null);
  const [status,setStatus] = useState(""),[busy,setBusy] = useState(false);
  const revision = useRef(0);
  useEffect(() => () => { if(result) URL.revokeObjectURL(result.url); },[result]);
  useEffect(() => () => { revision.current++; },[]);
  return <section className="nx-card nx-card-pad creator-card">
    <p>Escolha uma miniatura para gerar uma versão de até 2 MB. O processamento é feito neste navegador.</p>
    <label>Arquivo de imagem<input className="input" type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/bmp" onChange={async e => {
      const file = e.target.files?.[0], token = ++revision.current;
      setResult(null); setStatus(""); setBusy(Boolean(file));
      if (!file) return;
      try {
        const output = await compressThumbnail(file);
        if (token === revision.current) setResult({ ...output, url:URL.createObjectURL(output.blob), before:file.size, after:output.blob.size });
      } catch(error) { if (token === revision.current) setStatus(errorText(error)); }
      finally { if (token === revision.current) setBusy(false); }
    }}/></label>
    <p role="status">{busy ? "Comprimindo imagem…" : status}</p>
    {result && <><img className="creator-preview" src={result.url} alt="Miniatura pronta para baixar" /><p>{kb(result.before)} → <b>{kb(result.after)}</b> · {result.width} × {result.height} px</p><a className="nx-btn primary" href={result.url} download={`miniatura-garimpo.${result.extension}`}>Baixar miniatura</a></>}
  </section>;
}

function Sponsorship() {
  const [description,setDescription] = useState(""), [result,setResult] = useState<string[]|null>(null);
  return <section className="nx-card nx-card-pad creator-card">
    <p>Cole a descrição pública do vídeo para localizar trechos sobre publicidade, parcerias ou links de afiliados.</p>
    <label>Descrição do vídeo<textarea className="input" rows={8} value={description} maxLength={60000} onChange={e=>{setDescription(e.target.value);setResult(null);}} /></label>
    <button className="nx-btn primary" disabled={!description.trim()} onClick={()=>setResult(findDisclosures(description))}>Localizar divulgações</button>
    {result && <div aria-live="polite"><h2>Trechos para revisão</h2>{result.length ? <ul>{result.map(line=><li key={line}>{line}</li>)}</ul> : <p>Nenhuma declaração reconhecida na descrição.</p>}<p className="nx-note">Os trechos são indícios de divulgação. Valores e contratos dependem de informação do criador.</p></div>}
  </section>;
}

function Profit() {
  const [currency,setCurrency] = useState("BRL");
  const [fields,setFields] = useState({revenue:"",costs:"0",taxes:"0"});
  const revenue = moneyCents(fields.revenue), costs = moneyCents(fields.costs), taxes = moneyCents(fields.taxes);
  const net = revenue === null || costs === null || taxes === null ? null : revenue - costs - taxes;
  const format = (cents:number) => new Intl.NumberFormat("pt-BR",{style:"currency",currency}).format(cents / 100);
  return <section className="nx-card nx-card-pad creator-card">
    <p>Informe a receita, os custos e os tributos do mesmo período, na mesma moeda.</p>
    <label>Moeda<select className="select" value={currency} onChange={e=>setCurrency(e.target.value)}><option value="BRL">Real (BRL)</option><option value="USD">Dólar (USD)</option><option value="EUR">Euro (EUR)</option></select></label>
    <div className="creator-fields">{([["revenue","Receita"],["costs","Custos"],["taxes","Tributos"]] as const).map(([key,label])=><label key={key}>{label}<input className="input" inputMode="decimal" value={fields[key]} onChange={e=>setFields({...fields,[key]:e.target.value})}/></label>)}</div>
    <output className="creator-result"><strong>{net===null ? "Informe os valores, com até duas casas decimais." : `Resultado líquido ${format(net)}`}</strong>{net!==null && revenue!==null && revenue>0 && <span>Margem {(100*net/revenue).toLocaleString("pt-BR",{maximumFractionDigits:1})}%</span>}</output>
  </section>;
}

function Analytics() {
  const [report,setReport] = useState<ReturnType<typeof readStudioReport>|null>(null);
  const [videoDay,setVideoDay] = useState("");
  const [error,setError] = useState(""),[busy,setBusy] = useState(false);
  const counter=useRef(0);
  const daily=report?.daily.slice(-60) ?? [];
  const videos=(videoDay ? report?.byDay.get(videoDay) : report?.videos)?.slice(0,10) ?? [];
  const videoDays=[...(report?.byDay.keys() ?? [])].sort().reverse();
  const latest = report?.daily.at(-1), fmt = (n:number) => n.toLocaleString("pt-BR");
  const maximum=Math.max(1,...daily.map(row=>row.value));
  const download = () => {
    const canvas=document.createElement("canvas"); canvas.width=960; canvas.height=360;
    const ctx=canvas.getContext("2d"); if(!ctx){setError("O navegador não conseguiu criar a imagem.");return;}
    ctx.fillStyle="#fff";ctx.fillRect(0,0,960,360);ctx.fillStyle="#15254a";ctx.font="bold 28px sans-serif";
    ctx.fillText("Garimpo · Visualizações por dia",40,56);ctx.font="16px sans-serif";
    ctx.fillText(`${daily[0]?.label??""} a ${latest?.label??""} · dados do CSV do Studio`,40,86);
    const step=880/daily.length;
    daily.forEach(({value},i)=>{const ht=value/maximum*200;ctx.fillStyle="#243fae";ctx.fillRect(40+i*step,310-ht,Math.max(2,step-3),ht);});
    ctx.fillStyle="#15254a";ctx.fillText(`Último dia do relatório: ${fmt(latest?.value??0)} views`,40,342);
    const a=document.createElement("a");a.href=canvas.toDataURL("image/png");a.download="garimpo-views-sem-identificacao.png";a.click();
  };
  return <section className="nx-card nx-card-pad creator-card">
    <p>No modo avançado do YouTube Studio, exporte um CSV com Visualizações por data ou por conteúdo. O arquivo é lido aqui no navegador.</p>
    <div><a className="nx-btn" href={STUDIO} target="_blank" rel="noreferrer">Abrir YouTube Studio</a></div>
    <label>Relatório CSV do Studio<input className="input" type="file" accept=".csv,text/csv" onChange={async e=>{
      const file=e.target.files?.[0],token=++counter.current;setError("");setReport(null);setVideoDay("");setBusy(Boolean(file));
      try {if(!file)return;if(file.size>8_000_000)throw new Error("Use um CSV de até 8 MB.");const parsed=readStudioReport(await file.text());if(counter.current===token)setReport(parsed);}
      catch(e){if(counter.current===token)setError(errorText(e));}
      finally{if(counter.current===token)setBusy(false);}
    }}/></label>
    {busy && <p role="status">Lendo relatório…</p>}{error && <p role="alert">{error}</p>}
    {latest && <>
      <h2>Visualizações por dia</h2><p>{latest.label} · <b>{fmt(latest.value)} views</b> no último dia do relatório</p>
      <div className="creator-chart" aria-hidden="true">{daily.map(row=><div key={row.label} title={`${row.label} · ${fmt(row.value)} views`} style={{height:`${Math.max(1,100*row.value/maximum)}%`}}/>)}</div>
      <details><summary>Ver os valores do gráfico</summary><ul>{daily.map(row=><li key={row.label}>{row.label} · {fmt(row.value)} views</li>)}</ul></details>
      <button className="nx-btn primary" onClick={download}>Baixar imagem sem identificação</button>
      <p className="nx-note">O PNG contém datas e views. Receita, nome do canal e títulos dos vídeos ficam de fora.</p>
    </>}
    {!!report?.videos.length && <>
      <h2>Vídeos mais vistos no relatório</h2>
      {videoDays.length>0 && <label>Dia do ranking<select className="select" value={videoDay} onChange={e=>setVideoDay(e.target.value)}>
        <option value="">Todo o período</option>
        {videoDays.map(day=><option key={day}>{day}</option>)}
      </select></label>}
      <ol>{videos.map((row,i)=><li key={i}>{row.label} · {fmt(row.value)} views</li>)}</ol>
    </>}
  </section>;
}

const videoId = (value:string) => /^[\w-]{11}$/.test(value.trim()) ? value.trim() : "";
function Monetization({seed}: {seed:string}) {
  const [input,setInput] = useState(seed), [saved,setSaved] = useState(""), [state,setState] = useState(""), [message,setMessage]=useState("");
  const id=videoId(input);
  useEffect(()=>{setMessage("");setState("");setSaved("");if(!id)return;try{const entry=JSON.parse(localStorage.getItem("garimpo.studio.monetization."+id)??"null");setState(entry?.state??"");setSaved(entry?.date??"");}catch{/* storage unavailable */}},[id]);
  return <section className="nx-card nx-card-pad creator-card">
    <p>Consulte o status de um vídeo seu no Studio e registre aqui o que ele mostra. A anotação fica neste navegador.</p>
    <label>ID do vídeo do seu canal<input className="input" value={input} onChange={e=>setInput(e.target.value)} placeholder="11 caracteres do endereço do vídeo" /></label>
    <a className="nx-btn" href={id?`${STUDIO}video/${id}/monetization`:STUDIO} target="_blank" rel="noreferrer">Conferir no Studio</a>
    <label>Status informado pelo proprietário<select className="select" value={state} onChange={e=>setState(e.target.value)}><option value="">Selecione o status</option><option>Ativa</option><option>Limitada</option><option>Desativada</option><option>Em revisão</option></select></label>
    <button className="nx-btn primary" disabled={!id||!state} onClick={()=>{try{const date=new Date().toISOString();localStorage.setItem("garimpo.studio.monetization."+id,JSON.stringify({state,date}));setSaved(date);setMessage("Status anotado.");}catch{setMessage("O navegador não conseguiu guardar o status.");}}}>Guardar status</button>
    <p role="status">{message || (saved?`Última anotação em ${new Date(saved).toLocaleString("pt-BR")}`:"")}</p>
  </section>;
}

function AdPlanner({seed}: {seed:string}) {
  const [duration,setDuration] = useState(""),[text,setText] = useState(""), [message,setMessage] = useState("");
  const length=readTimestamp(duration.trim());
  const markers=text.split(/\r?\n/).map(line=>readTimestamp(line.trim().split(/\s+/)[0]??"")).filter((value):value is number=>value!==null);
  const suggestions=suggestAdBreaks(length??0,markers);
  return <section className="nx-card nx-card-pad creator-card">
    <p>Informe a duração e cole os tempos dos capítulos, cortes ou pausas naturais, um por linha. Revise as sugestões antes de aplicar no Studio.</p>
    <label>Duração do vídeo<input className="input" placeholder="15:30" value={duration} onChange={e=>setDuration(e.target.value)}/></label>
    <label>Tempos das pausas<textarea className="input" rows={6} placeholder={"2:15 Fim da introdução\n6:30 Mudança de capítulo"} value={text} onChange={e=>setText(e.target.value)} /></label>
    {duration && <p role="status">{length===null?"Use m:ss ou h:mm:ss.":length<480?"Anúncios intermediários exigem pelo menos 8 minutos em vídeos monetizados elegíveis.":suggestions.length?suggestions.map(formatTimestamp).join(" · "):"Informe pausas após os dois primeiros minutos e antes dos 90 segundos finais."}</p>}
    <div className="creator-actions"><button className="nx-btn" disabled={!suggestions.length} onClick={async()=>{try{await navigator.clipboard.writeText(suggestions.map(formatTimestamp).join("\n"));setMessage("Tempos copiados.");}catch{setMessage("Copie os tempos exibidos acima.");}}}>Copiar tempos</button><a className="nx-btn primary" href={seed?`${STUDIO}video/${seed}/monetization`:STUDIO} target="_blank" rel="noreferrer">Abrir Studio para aplicar</a></div>
    <p role="status">{message}</p>
  </section>;
}

const UPLOAD_CHECKS = ["Revisei título, descrição e miniatura", "Conferi público, restrições e promoção paga", "Revisei as verificações de direitos autorais", "Conferi monetização e visibilidade no Studio"];
function UploadReview() {
  const [checks,setChecks]=useState<string[]>([]);
  return <section className="nx-card nx-card-pad creator-card">
    <p>Use a lista durante a publicação. As verificações e a visibilidade são escolhidas no YouTube Studio.</p>
    {UPLOAD_CHECKS.map(check=><label className="creator-check" key={check}><input type="checkbox" checked={checks.includes(check)} onChange={e=>setChecks(e.target.checked?[...checks,check]:checks.filter(c=>c!==check))}/>{check}</label>)}
    <p role="status">{checks.length} de {UPLOAD_CHECKS.length} etapas revistas</p>
    <a className="nx-btn primary" href={STUDIO} target="_blank" rel="noreferrer">Abrir YouTube Studio</a>
  </section>;
}

