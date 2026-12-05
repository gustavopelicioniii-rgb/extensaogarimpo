import { createContext, useContext, useState, type ReactNode } from "react";
import { api, href, useApi } from "./lib";
import { BookmarkMetrics, type BookmarkMetricData } from "./BookmarkMetrics";
import { Icon } from "./Icon";
import { PageHead } from "./App";
type Data = BookmarkMetricData & { title: string; collection?: string; channelId?: string; channelTitle?: string; thumbUrl?: string | null };
type Bookmark = { kind: "video" | "channel"; id: string; data: Data };
const Context = createContext<{items:Bookmark[];loading:boolean;error:string|null;reload:()=>void}>({items:[],loading:true,error:null,reload:()=>{}});
export function BookmarksProvider({children}:{children:ReactNode}) {
 const {data,error,reload}=useApi<{items:Bookmark[]}>("/api/bookmarks");
 return <Context.Provider value={{items:data?.items??[],loading:!data&&!error,error,reload}}>{children}</Context.Provider>;
}
export const useBookmarks = () => useContext(Context);
export function SaveButton({kind,id,data}:Bookmark) {
 const state=useContext(Context), exists=state.items.some(item=>item.kind===kind&&item.id===id);
 const [busy,setBusy]=useState(false), [error,setError]=useState("");
 return <span className="bookmark-action"><button type="button" className={`btn sm${exists?" bookmark-saved":""}`} disabled={busy||state.loading} aria-pressed={exists} onClick={async()=>{
 setBusy(true);setError("");try{await api(`/api/bookmarks/${kind}/${encodeURIComponent(id)}`,{method:exists?"DELETE":"PUT",...(exists?{}:{body:data})});state.reload();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }}><Icon name="bookmark"/>{busy?"Salvando…":exists?(kind==="video"?"Vídeo salvo":"Canal salvo"):(kind==="video"?"Salvar vídeo":"Salvar canal")}</button>{(error||state.error)&&<small role="alert">{error||state.error}</small>}</span>;
}
export function BookmarksPage() {
 const {items,loading,error,reload}=useContext(Context);const [filter,setFilter]=useState("all");const [collection,setCollection]=useState("");const [failure,setFailure]=useState("");const visible=items.filter(item=>(filter==="all"||item.kind===filter)&&(!collection||item.data.collection===collection));
 return <div><PageHead eyebrow="Minha base · Salvos" title="Favoritos" lede="Vídeos e canais guardados para explorar e modelar depois."/>
 <div className="seg" role="group" aria-label="Tipo de favorito">{([["all","Todos"],["video","Vídeos"],["channel","Canais"]] as const).map(([id,label])=><button key={id} className={filter===id?"on":""} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}</div>
 <label className="collection-filter">Coleção<select className="select" value={collection} onChange={e=>setCollection(e.target.value)}><option value="">Todas as coleções</option>{[...new Set(items.map(i=>i.data.collection).filter(Boolean))].map(name=><option key={name} value={name}>{name}</option>)}</select></label>
{(error||failure)&&<p role="alert">{error||failure}</p>}{loading&&<p role="status">Carregando favoritos…</p>}{!loading&&!error&&!visible.length&&<div className="panel pad section"><h2>Nenhum favorito ainda</h2><p>Use Salvar vídeo ou Salvar canal nos resultados.</p><a className="btn primary" href={href("/descoberta")}>Descobrir vídeos</a></div>}
 <div className="bookmark-grid section">{visible.map(item=><article className="panel pad" key={item.kind+item.id}>
 {item.kind==="video"&&item.data.thumbUrl&&<img className="bookmark-cover" src={item.data.thumbUrl} alt="" loading="lazy"/>}<span className="muted">{item.kind==="video"?"Vídeo":"Canal"}</span>
 <h3><a href={`https://www.youtube.com/${item.kind==="video"?"watch?v=":"channel/"}${item.id}`} target="_blank" rel="noreferrer">{item.data.title}</a></h3>{item.kind==="video"&&<BookmarkMetrics data={item.data}/>}<label className="collection-filter">Coleção do projeto<input className="input" maxLength={80} defaultValue={item.data.collection??""} placeholder="Ex.: Carros em inglês" onBlur={async e=>{const value=e.target.value.trim();if(value===(item.data.collection??""))return;try{await api(`/api/bookmarks/${item.kind}/${item.id}`,{method:"PUT",body:{...item.data,collection:value}});setFailure("");reload();}catch(error){setFailure((error as Error).message);}}}/></label><SaveButton {...item}/>{item.kind==="video"&&<a href={href("/thumbs",{video:item.id})}>Modelar thumb →</a>}
 </article>)}</div></div>;
}

