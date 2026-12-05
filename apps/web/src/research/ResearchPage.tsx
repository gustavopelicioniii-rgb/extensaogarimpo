import { opportunity, CHANNEL_SEARCH_DEFAULTS, type ChannelCard, type DiscoveryVideoPage, type RadarFeed, type ResearchKeyword, type VideoCard } from "@minerador/core";
import { useEffect, useRef, useState } from "react";
import { Avatar, Empty, ErrorBox, Loading, useTasks } from "../components";
import { SaveButton } from "../Bookmarks";
import { SearchBudget } from "../SearchBudget";
import { Icon, type IconName } from "../Icon";
import { api, fmt, fmtC, href, qs, useApi, useQueryState, type Route } from "../lib";
import { Candidates } from "../pages/Discovery";
import { ResultCard, VideoDetails } from "./ResultCard";
import { KeywordPanel, exportRows } from "./KeywordPanel";
import { FILTER_DEFAULTS, localVideoMatch, researchFilters } from "./Filters";
import { ResearchFilters } from "./Filters";
import { SelectionPanel } from "./SelectionPanel";
import { ChannelIdeas } from "./ChannelIdeas";
import { QuickSearch } from "./QuickSearch";
import { AI_PLACEHOLDER, IntentSummary, interpretIntent, intentPatch, type AiIntent } from "./IntentSearch";
import "./research.css";
const TABS:[string,string,IconName][]=[["para-voce","Para você","sparkle"],["palavras-chave","Palavras-chave","search"],["videos","Vídeos","play"],["shorts","Shorts","bolt"],["canais","Canais","channels"],["miniaturas","Miniaturas","image"]];
type PageData<T>={items:T[];total:number;sampledAt:string};

export function ResearchPage({route}:{route:Route}){
 const initialTab=route.params.get("aba")??(route.params.get("modo")==="canais"?"canais":route.params.get("modo")==="videos"||route.params.has("q")?"videos":"para-voce");
 const tab=TABS.some(([id])=>id===initialTab)?initialTab:"para-voce";
 const {tasks,start,version}=useTasks();
 const f=researchFilters(route);const state=useQueryState(route,{...FILTER_DEFAULTS,aba:"para-voce",q:"",fonte:"base",pagina:"0"});
 const query=route.params.get("q")??"";const source=state.get("fonte");const external=source==="youtube";
 const [draft,setDraft]=useState(query);useEffect(()=>setDraft(query),[query]);
 const [selected,setSelected]=useState<VideoCard|null>(null);
 const [submitting,setSubmitting]=useState(false),[failure,setFailure]=useState("");
 const [externalPage,setExternalPage]=useState<(DiscoveryVideoPage&{key:string})|null>(null);
 const [channelTask,setChannelTask]=useState<number|null>(null);
 const [more,setMore]=useState(false);const request=useRef(0);
 const [picked,setPicked]=useState<Map<string,VideoCard>>(new Map());
 const togglePick=(v:VideoCard)=>setPicked(current=>{const next=new Map(current);if(next.has(v.videoId))next.delete(v.videoId);else if(next.size<50)next.set(v.videoId,v);return next;});
 const [channelMode,setChannelMode]=useState("all");
 // Pesquisa por descrição: a IA lê o pedido, preenche os filtros e a busca roda sozinha no YouTube.
 const [aiMode,setAiMode]=useState(false),[aiText,setAiText]=useState(""),[intent,setIntent]=useState<AiIntent|null>(null);
 const searchInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{
  const selector=".research-workspace details";
  const close=(event:MouseEvent)=>document.querySelectorAll<HTMLDetailsElement>(`${selector}[open]`).forEach(node=>{if(!node.contains(event.target as Node))node.open=false;});
  const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")document.querySelectorAll<HTMLDetailsElement>(`${selector}[open]`).forEach(node=>{node.open=false;node.querySelector("summary")?.focus();});};
  const exclusive=(event:Event)=>{const target=event.target;if(target instanceof HTMLDetailsElement&&target.open&&target.closest(".research-workspace"))document.querySelectorAll<HTMLDetailsElement>(`${selector}[open]`).forEach(node=>{if(node!==target&&!node.contains(target)&&!target.contains(node))node.open=false;});};
  document.addEventListener("click",close);document.addEventListener("keydown",escape);document.addEventListener("toggle",exclusive,true);
  return()=>{document.removeEventListener("click",close);document.removeEventListener("keydown",escape);document.removeEventListener("toggle",exclusive,true);};
 },[]);
 const offset=Math.max(0,Math.min(10000,Number(state.get("pagina"))||0));
 const set=(patch:Record<string,string|null>)=>state.set({...patch,pagina:null});
 const mode=tab==="shorts"?"shorts":tab==="miniaturas"?"all":"long";
 const externalKey=(q:string)=>JSON.stringify([q,mode,f.language,f.days,f.unknown,f.sort==="recent"]);
 const key=externalKey(query);
 const parameters={since:route.params.get("since"),...f,q:query,format:mode,minOutlier:f.gems?String(Math.max(5,Number(f.minOutlier)||0)):f.minOutlier,limit:48,offset};
 const baseVideos=useApi<PageData<VideoCard>>(!external&&["videos","shorts","miniaturas"].includes(tab)?`/api/research/videos${qs({...parameters,v:version})}`:null);
 const baseChannels=useApi<PageData<ChannelCard>>(tab==="canais"&&!external?`/api/research/channels${qs({...parameters,minOutlier:channelMode==="rising"?String(Math.max(2,Number(f.minOutlier)||0)):f.minOutlier,v:version})}`:null);
 const radar=useApi<RadarFeed>(tab==="para-voce"?`/api/radar?v=${version}`:null);
 const picks=useApi<PageData<VideoCard>>(tab==="para-voce"?`/api/research/videos?days=90&format=long&sort=opportunity&limit=8&minOutlier=2`:null);
 const words=useApi<{items:ResearchKeyword[]}>(tab==="para-voce"?`/api/research/keywords?days=30&format=all`:null);
 const task=tasks.find(t=>t.id===channelTask);
 const taskBusy=task?.status==="queued"||task?.status==="running";
 const runSearch=async(override?:string)=>{
  setFailure("");const q=(override??draft).trim();if(external&&!q){setFailure("Digite um tema para pesquisar no YouTube.");return;}
  if(q!==query)state.set({q,aba:tab==="para-voce"?"videos":tab,pagina:null});
  if(!external||tab==="para-voce"||tab==="palavras-chave"){if(tab==="para-voce")state.set({aba:"videos",q,pagina:null});return;}
  const current=++request.current;setSubmitting(true);setFailure("");
  try{
   if(tab==="canais"){
    const result=await start({search:{...CHANNEL_SEARCH_DEFAULTS,query:q,language:f.language,region:f.country,days:Number(f.days),minViews:Number(f.minViews)||1,minVideos:Number(f.minVideos)||1,minSubs:f.minSubs?Number(f.minSubs):null,maxSubs:f.maxSubs?Number(f.maxSubs):null,maxAgeDays:f.maxAge?Number(f.maxAge):3650,includeUncertainLanguage:!!f.unknown}});
    if(result)setChannelTask(result.id);
   }else{
    const page=await api<DiscoveryVideoPage>(`/api/discovery/videos${qs({q,language:f.language,days:f.days,sort:f.sort==="recent"?"pace":"views",format:mode,unknown:f.unknown})}`);
    if(request.current===current)setExternalPage({...page,key:externalKey(q)});
   }
  }catch(error){setFailure((error as Error).message);}finally{if(current===request.current)setSubmitting(false);window.dispatchEvent(new Event("garimpo:quota"));}
 };
 const runAi=async()=>{
  const text=aiText.trim();if(!text)return;
  setSubmitting(true);setFailure("");
  try{const read=await interpretIntent(text);setIntent(read);setDraft(read.criteria.q??"");state.set(intentPatch(read));}
  catch(error){setFailure((error as Error).message);setSubmitting(false);}
 };
 const autoKey=route.params.get("auto")==="1"?route.params.toString():"";const autoRan=useRef("");
 useEffect(()=>{
  // A trava evita rodar duas vezes o mesmo pedido; ela se solta quando o "auto" sai do endereço, para o mesmo pedido poder ser repetido.
  if(!autoKey){autoRan.current="";return;}
  if(autoRan.current===autoKey)return;autoRan.current=autoKey;
  state.set({auto:null});setSubmitting(false);void runSearch(query);
 },[autoKey]);
 const loadExternal=async()=>{
  if(!externalPage?.nextPageToken||externalPage.key!==key||more)return;setMore(true);setFailure("");
  try{
   const page=await api<DiscoveryVideoPage>(`/api/discovery/videos${qs({q:query,language:f.language,days:f.days,sort:f.sort==="recent"?"pace":"views",format:mode,unknown:f.unknown,pageToken:externalPage.nextPageToken,searchedAt:externalPage.searchedAt})}`);
   const unique=new Map(externalPage.items.map(v=>[v.videoId,v]));page.items.forEach(v=>unique.set(v.videoId,v));setExternalPage({...page,items:[...unique.values()],key});
  }catch(error){setFailure((error as Error).message);}finally{setMore(false);window.dispatchEvent(new Event("garimpo:quota"));}
 };
 const videos=(external?(externalPage?.key===key?externalPage.items:[]).filter(v=>localVideoMatch(v,f)):baseVideos.data?.items??[]).slice().sort((a,b)=>f.sort==="opportunity"?opportunity(b).score-opportunity(a).score:f.sort==="recent"?Date.parse(b.publishedAt)-Date.parse(a.publishedAt):f.sort==="views"?(b.views??-1)-(a.views??-1):f.sort==="subs"?(b.subs??-1)-(a.subs??-1):f.sort==="outlier"?(b.outlier??-1)-(a.outlier??-1):((b.vph??b.vphLifetime)??-1)-((a.vph??a.vphLifetime)??-1));
 const error=failure||(!external&&(tab==="canais"?baseChannels.error:baseVideos.error));
 const loading=submitting||(!external&&["videos","shorts","miniaturas"].includes(tab)&&baseVideos.loading)||(!external&&tab==="canais"&&baseChannels.loading);
 const placeholder=tab==="canais"?"Encontrar um canal em ascensão…":tab==="shorts"?"Descobrir um Short para modelar…":tab==="miniaturas"?"Pesquisar miniaturas de um tema…":tab==="palavras-chave"?"Explorar uma palavra-chave…":"Pesquisar um tema, nicho ou vídeo…";
 const shownPicks=radar.data?.videos.filter(v=>!v.isShort).slice(0,8)??[];
 const recommended=(shownPicks.length?shownPicks:picks.data?.items??[]).slice().sort((a,b)=>opportunity(b).score-opportunity(a).score);
 return <div className="research-workspace">
  <header className="research-header"><div><span className="research-eyebrow">Explorar</span><h1>Pesquisa</h1></div><form className={`research-search${aiMode?" ai-mode":""}`} role="search" aria-label="Pesquisa de referências" onSubmit={event=>{event.preventDefault();void (aiMode?runAi():runSearch());}}><button type="button" className="research-ai-toggle" aria-pressed={aiMode} title={aiMode?"Voltar à pesquisa por palavra-chave":"Descrever o que procuro e deixar a IA pesquisar no YouTube"} onClick={()=>{setAiMode(!aiMode);setFailure("");setTimeout(()=>searchInput.current?.focus(),0);}}><Icon name={aiMode?"sparkle":"search"}/><span>IA</span></button>{aiMode?<input ref={searchInput} aria-label="Descreva o que procura" value={aiText} maxLength={500} placeholder={AI_PLACEHOLDER} onChange={e=>setAiText(e.target.value)}/>:<input ref={searchInput} aria-label="Pesquisar tema ou palavra-chave" value={draft} maxLength={200} placeholder={placeholder} onChange={e=>setDraft(e.target.value)}/>}{(aiMode?aiText:draft)&&<button type="button" className="research-clear" aria-label="Limpar pesquisa" onClick={()=>{if(aiMode)setAiText("");else{setDraft("");set({q:null});}}}><Icon name="close"/></button>}<button className="btn primary" disabled={submitting||more||(tab==="canais"&&external&&taskBusy)||(aiMode&&!aiText.trim())}>{submitting?(aiMode?"Entendendo…":"Pesquisando…"):aiMode?"Pesquisar com IA":"Pesquisar"}</button></form></header>
  <nav className="research-tabs" aria-label="Tipos de pesquisa">{TABS.map(([id,label,icon])=><a href={href("/descoberta",{...Object.fromEntries(route.params),aba:id,pagina:null,modo:null})} key={id} aria-current={tab===id?"page":undefined} onClick={()=>{setSelected(null);setFailure("");}}><Icon name={icon}/>{label}</a>)}</nav>
  <div className="research-helpers">
   <details className="research-inspiration" open={tab==="para-voce"}><summary>Estou sem ideias · encontrar um nicho para meu canal</summary><ChannelIdeas onOpen={setSelected}/></details>
  </div>
  {intent&&<IntentSummary intent={intent} onEdit={()=>{setAiMode(true);setTimeout(()=>searchInput.current?.focus(),0);}} onClose={()=>setIntent(null)}/>}
  <QuickSearch route={route}/>
  {tab==="para-voce"?<>
   <section className="research-section"><div className="research-section-head"><h2><Icon name="search"/>Seus temas de interesse</h2><a href={href("/configuracoes",{secao:"radar"})}>Editar interesses <Icon name="arrow"/></a></div>
    {radar.data?.settings.preferences?.topic?<div className="research-interest"><Icon name="sparkle"/><div><strong>{radar.data.settings.preferences.topic}</strong><p>Preferências salvas do seu radar. Abra um formato ou pesquise novos temas.</p></div><a className="btn" href={href("/descoberta",{aba:"videos",q:radar.data.settings.preferences.topic})}>Explorar tema</a></div>:<div className="research-interest-empty"><span className="research-interest-icon"><Icon name="sparkle"/></span><h3>O que você quer criar?</h3><p>Escolha seus interesses para orientar as próximas varreduras.</p><a className="btn" href={href("/configuracoes",{secao:"radar"})}>Adicionar interesses</a></div>}
   </section>
   <section className="research-section"><div className="research-section-head"><h2><Icon name="play"/>{shownPicks.length?"Vídeos para você modelar":"Outliers na sua base"}</h2><a href={href("/descoberta",{aba:"videos",minOutlier:2})}>Mostrar tudo <Icon name="arrow"/></a></div>{radar.error||picks.error?<ErrorBox error={radar.error||picks.error!}/>:!radar.data&&!picks.data?<Loading/>:recommended.length?<div className="research-shelf">{recommended.map(v=><ResultCard key={v.videoId} video={v} onOpen={setSelected}/>)}</div>:<Empty title="Ainda não há referências suficientes"><a href={href("/descoberta",{aba:"videos",fonte:"youtube"})}>Buscar no YouTube</a></Empty>}</section>
   <section className="research-section"><div className="research-section-head"><h2><Icon name="trend"/>Palavras-chave presentes na base</h2><a href={href("/descoberta",{aba:"palavras-chave",days:30})}>Mostrar tudo <Icon name="arrow"/></a></div>{words.error?<ErrorBox error={words.error}/>:!words.data?<Loading h={80}/>:<ol className="research-topic-list">{(()=>{const top=words.data.items.slice(0,8);const max=Math.max(1,...top.map(r=>r.videos));return top.map((row,i)=><li key={row.term}><button onClick={()=>state.set({aba:"palavras-chave",q:row.term,days:"30"})}><span className="topic-rank">{String(i+1).padStart(2,"0")}</span><span className="topic-main"><b>{row.term}</b><span className="topic-bar" aria-hidden="true"><i style={{width:`${row.videos/max*100}%`}}/></span></span><span className="topic-nums"><b>{fmt(row.videos)}</b><small>vídeos</small></span><span className="topic-nums"><b>{fmtC(row.views)}</b><small>views</small></span></button></li>);})()}</ol>}</section>
  </>:tab==="palavras-chave"?<KeywordPanel query={query} language={f.language} days={route.params.get("days")??"30"} onDays={days=>set({days})} onLanguage={language=>set({language})} onQuery={q=>set({q})}/>:<>
   <div className="research-toolbar">
   <div className="research-source-row"><div className="research-source" role="group" aria-label="Fonte da pesquisa"><button aria-pressed={!external} onClick={()=>{setFailure("");set({fonte:"base"});}}>Minha base</button><button aria-pressed={external} onClick={()=>{setFailure("");set({fonte:"youtube"});}}>Buscar no YouTube</button></div><span>{external?"Busca externa · consome cota apenas ao pesquisar":"Vídeos e canais já coletados · sem consumir cota"}</span>{!external&&videos.length>0&&tab!=="canais"&&<button className="btn ghost sm" onClick={()=>exportRows([["Vídeo","Canal","Visualizações","Duração (s)","Outlier","Views/h","URL"],...videos.map(v=>[v.title,v.channelTitle,v.views,v.durationSec,v.outlier,v.vph??v.vphLifetime,`https://www.youtube.com/watch?v=${v.videoId}`])],"garimpo-videos.csv")}><Icon name="download"/>Exportar</button>}</div>
   {tab==="canais"&&!external&&<div className="research-subtabs" role="group" aria-label="Seleção de canais"><button className={channelMode==="all"?"active":""} aria-pressed={channelMode==="all"} onClick={()=>setChannelMode("all")}>Todos</button><button className={channelMode==="rising"?"active":""} aria-pressed={channelMode==="rising"} onClick={()=>setChannelMode("rising")}>Com vídeos acima da média · 2×+</button></div>}
   {external&&<p className="research-data-note">Inscritos e país dependem dos dados públicos do canal. Outlier e classificação sem rosto só estão disponíveis para referências já analisadas na base.</p>}
   <ResearchFilters filters={f} set={set} channels={tab==="canais"} external={external}/>
   </div>
   <SelectionPanel videos={[...picked.values()]} clear={()=>setPicked(new Map())}/>
   {error&&<ErrorBox error={error}/>}{loading&&<Loading h={240}/>}
   {external&&externalPage&&externalPage.key!==key&&tab!=="canais"&&<p role="status" className="research-notice">Filtros ou consulta alterados. Pesquise novamente para atualizar os resultados externos.</p>}
   {!loading&&tab==="canais"?(external?<>{taskBusy&&<p role="status">Buscando canais… {task?.log.at(-1)}</p>}{task?.error&&<ErrorBox error={task.error}/>}<p className="research-data-note">A busca externa analisa vídeos recentes e canais que atendem aos critérios; a classificação sem rosto pode exigir análise posterior. A região orienta a busca do YouTube e não confirma o país do canal.</p>{task?.status==="done"&&task.runId?<Candidates runId={task.runId} shortlist days={Number(f.days)}/>:!taskBusy&&!task&&<Empty title="Pesquise um tema para encontrar novos canais"/>}</>:<><p className="research-results-count">{fmt(baseChannels.data?.total??0)} canais encontrados</p><div className="research-channel-grid">{baseChannels.data?.items.map(c=><article className="research-channel-card" key={c.channelId}><a href={href(`/canal/${c.channelId}`)}><Avatar src={c.avatarUrl} lg/><div><h3>{c.title}</h3><span>{fmtC(c.subs)} inscritos · {fmtC(c.totalViews)} visualizações</span><small>{c.ageDays==null?"Idade indisponível":`${fmt(c.ageDays)} dias de canal`}{c.maxOutlier30d!=null?` · ${fmtC(c.maxOutlier30d)}× maior outlier`:""}</small></div></a><SaveButton kind="channel" id={c.channelId} data={{title:c.title}}/></article>)}</div>{baseChannels.data?.items.length===0&&<Empty title="Nenhum canal com esses filtros"><button className="btn" onClick={()=>set({...FILTER_DEFAULTS,q:null})}>Limpar filtros</button></Empty>}</>):null}
   {!loading&&tab!=="canais"&&<>{(external?(externalPage?.key===key?externalPage:null):baseVideos.data)?<><p className="research-results-count">{picked.size>=50&&"Limite de 50 selecionados. "}{fmt(external?videos.length:baseVideos.data?.total??0)} {tab==="shorts"?"Shorts":tab==="miniaturas"?"miniaturas":"vídeos"}{external?" neste lote":" na base"}{tab==="shorts"&&" · formato estimado pela duração"}</p><div className={`research-result-grid${tab==="shorts"?" research-short-grid":""}`}>{videos.map(v=><ResultCard key={v.videoId} video={v} selected={picked.has(v.videoId)} onSelect={togglePick} mode={tab==="shorts"?"short":tab==="miniaturas"?"thumb":"video"} onOpen={setSelected}/>)}</div>{!videos.length&&<Empty title="Nenhum resultado com esses critérios"><p>Amplie o período ou reduza os limites. Dados desconhecidos não passam por filtros numéricos.</p></Empty>}</>:external?<Empty title="Qual tema você quer explorar?"><p>Digite um nicho e clique em Pesquisar. A consulta será feita no YouTube.</p></Empty>:null}</>}
   {!loading&&!external&&((tab==="canais"?baseChannels.data?.total:baseVideos.data?.total)??0)>48&&<div className="research-pagination"><button className="btn" disabled={!offset} onClick={()=>state.set({pagina:String(Math.max(0,offset-48))})}>Anterior</button><span>Página {Math.floor(offset/48)+1}</span><button className="btn" disabled={offset+48>=((tab==="canais"?baseChannels.data?.total:baseVideos.data?.total)??0)} onClick={()=>state.set({pagina:String(offset+48)})}>Próxima</button></div>}
   {external&&externalPage?.nextPageToken&&externalPage.key===key&&tab!=="canais"&&<div className="research-pagination"><button className="btn" disabled={more} onClick={()=>void loadExternal()}>{more?"Carregando…":"Carregar mais resultados"}</button></div>}
  </>}
  <footer className="research-footer"><SearchBudget/><a className="research-footer-link" href={href("/descoberta/historico")}>Buscas salvas e histórico <Icon name="arrow"/></a></footer>
  {selected&&<VideoDetails video={selected} onClose={()=>setSelected(null)}/>}
 </div>;
}
