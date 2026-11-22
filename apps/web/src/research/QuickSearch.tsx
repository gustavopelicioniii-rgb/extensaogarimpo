import { useState } from "react";
import { RESEARCH_PRESETS, type RadarFeed } from "@minerador/core";
import { api, href, useApi, type Route } from "../lib";
import { FILTER_DEFAULTS } from "./Filters";
interface Saved { id:string;name:string;criteria:Record<string,string>;last_seen_at:string }
export function QuickSearch({route}:{route:Route}){
 const saved=useApi<{items:Saved[]}>("/api/research-saved");
 const [name,setName]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const tab=route.params.get("aba")??"videos";
 const criteria=Object.fromEntries([...route.params].filter(([key,value])=>value&&!['pagina','since','saved','run','modo'].includes(key)));
 const validTab=['videos','shorts','canais','miniaturas'].includes(tab)?tab:"videos";
 const action=async(fn:()=>Promise<unknown>)=>{setBusy(true);setMessage("");try{await fn();saved.reload();}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}};
 return <section className="research-shortcuts" aria-label="Atalhos e buscas salvas"><div className="research-shortcut-row"><span>Comece por</span>{RESEARCH_PRESETS.map(p=><a className="btn sm" key={p.id} href={href("/descoberta",{q:route.params.get("q"),fonte:"base",...p.criteria})}>{p.label}</a>)}
 <details><summary className="btn sm">Minhas buscas{saved.data?.items.length?` · ${saved.data.items.length}`:""}</summary><div className="research-saved-panel">
 <form onSubmit={e=>{e.preventDefault();void action(async()=>{await api("/api/research-saved",{method:"POST",body:{name,criteria:Object.fromEntries(Object.entries({...FILTER_DEFAULTS,...criteria,aba:validTab,fonte:"base"}).filter(([,value])=>value!==""))}});setName("");setMessage("Busca salva. Reabrir não consome cota do YouTube.");});}}><label>Nome da busca<input className="input" maxLength={80} required value={name} onChange={e=>setName(e.target.value)} placeholder="Ex.: carros antigos em inglês"/></label><button className="btn" disabled={busy||!name.trim()}>Salvar critérios atuais</button></form>
 {saved.data?.items.map(item=><div className="research-saved-item" key={item.id}><a href={href("/descoberta",item.criteria)}>{item.name}</a><a href={href("/acompanhar",{busca:item.id})}>Acompanhar</a><a href={href("/descoberta",{...item.criteria,aba:item.criteria.aba==='canais'?'videos':item.criteria.aba,since:item.last_seen_at,saved:item.id})}>Novos publicados</a><button className="btn ghost sm" disabled={busy} aria-label={`Remover busca ${item.name}`} onClick={()=>void action(()=>api(`/api/research-saved/${item.id}`,{method:"DELETE"}))}>Remover</button></div>)}
 {!saved.data&&!saved.error&&<p>Carregando buscas…</p>}{saved.data?.items.length===0&&<p>Salve seus filtros para reutilizar depois.</p>}{saved.error&&<p role="alert">{saved.error}</p>}
 <details><summary>Usar este tema no radar diário</summary><p>Aplica tema, idioma, formato e máximo de inscritos ao radar único. Os demais filtros ficam na busca salva. Não inicia coleta nem altera a ativação do agendamento.</p><button className="btn" disabled={busy||!(route.params.get("q")??"").trim()||(route.params.get("q")??"").length>100} onClick={()=>void action(async()=>{const feed=await api<RadarFeed>("/api/radar");await api("/api/radar/settings",{method:"PUT",body:{...feed.settings,preferences:{topic:route.params.get("q"),languages:route.params.get("language")?[route.params.get("language")]:['pt','en'],format:tab==='shorts'?'shorts':tab==='videos'?'long':'all',maxSubs:route.params.has("maxSubs")?Number(route.params.get("maxSubs")):null}}});setMessage(feed.scheduled&&feed.settings.enabled?"Tema aplicado à próxima varredura diária.":"Preferências salvas. Ative o agendamento em Configurações para varreduras diárias.");})}>Aplicar ao radar</button><a href={href("/configuracoes",{secao:"radar"})}>Configurar varredura</a></details>
 </div></details></div>
 {route.params.has("since")&&<div className="research-notice">Vídeos publicados depois de {new Date(route.params.get("since")!).toLocaleString('pt-BR')}.<button className="btn sm" disabled={busy} onClick={()=>void action(async()=>{const id=route.params.get('saved');if(id)await api(`/api/research-saved/${id}/seen`,{method:'POST'});const next=new URLSearchParams(route.params);next.delete('since');next.delete('saved');window.location.hash='/descoberta?'+next.toString();})}>Marcar como vistos</button></div>}
 {message&&<p role="status">{message}</p>}
 </section>;
}

