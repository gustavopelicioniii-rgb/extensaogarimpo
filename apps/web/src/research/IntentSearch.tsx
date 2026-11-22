import {useState} from "react";
import {parseResearchIntent,type ResearchIntent} from "@minerador/core";
import {href} from "../lib";
export function IntentSearch(){
 const [text,setText]=useState(""),[preview,setPreview]=useState<ResearchIntent|null>(null);
 return <details className="intent-search"><summary>Descrever o que procuro</summary><div>
 <form onSubmit={e=>{e.preventDefault();setPreview(parseResearchIntent(text));}}><label>Descreva sua pesquisa<input className="input" maxLength={500} required value={text} onChange={e=>{setText(e.target.value);setPreview(null);}} placeholder="Vídeos longos sem rosto em inglês sobre carros antigos nos últimos 60 dias"/></label><button className="btn" disabled={!text.trim()}>Revisar filtros</button></form>
 {preview&&<section className="intent-preview" aria-label="Revisar pesquisa"><h3>Confira antes de pesquisar</h3><label>Tema<input className="input" value={preview.query} onChange={e=>setPreview({...preview,query:e.target.value,criteria:{...preview.criteria,q:e.target.value}})}/></label><ul>{preview.explanations.map(line=><li key={line}>{line}</li>)}</ul>{preview.warnings.map(line=><p key={line}>{line}</p>)}<p className="muted">Critérios extraídos por regras locais. Você pode ajustar todos os filtros depois de aplicar.</p><a className="btn primary" href={href("/descoberta",preview.criteria)}>Aplicar à pesquisa</a></section>}
 </div></details>;
}
