import { opportunity, type VideoCard } from "@minerador/core";
import { useEffect, useRef } from "react";
import { Assay, Avatar } from "../components";
import { SaveButton } from "../Bookmarks";
import { ReferenceProject } from "../ReferenceProject";
import { Icon } from "../Icon";
import { fmtC, fmtAgo, fmtDur, href, ytVideo, fmt } from "../lib";

export function ResultCard({video:v,onOpen,mode="video",selected,onSelect}:{selected?:boolean;onSelect?:(v:VideoCard)=>void;video:VideoCard;onOpen:(v:VideoCard)=>void;mode?:"video"|"short"|"thumb"}){
 const pace=v.vph??v.vphLifetime;
 return <article className={`research-card research-card-${mode}`}>
  {onSelect&&<label className="research-pick"><input type="checkbox" aria-label={`Selecionar vídeo ${v.title}`} checked={!!selected} onChange={()=>onSelect(v)}/></label>}
  <button className="research-cover" onClick={()=>onOpen(v)} aria-label={`Ver detalhes: ${v.title}`}>
   {v.thumbUrl?<img src={v.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer"/>:<span className="research-no-cover"><Icon name="image"/>Sem miniatura</span>}
   <span className="research-duration">{fmtDur(v.durationSec)}</span>
  </button>
  <div className="research-card-content">
   <div className="research-card-signals"><Assay value={v.outlier}/>{pace!=null&&<span className="research-pace" title={v.vph==null?"Média por hora desde a publicação":"Ritmo medido entre coletas"}>{fmtC(pace)} views/h{v.vph==null?" · média":""}</span>}
   <details className="research-card-menu"><summary aria-label={`Ações: ${v.title}`}><span aria-hidden="true">⋯</span></summary><div>
    <button onClick={()=>onOpen(v)}><Icon name="play"/>Detalhes do vídeo</button>
    <a href={href("/moldes",{video:v.videoId,titulo:v.title})}><Icon name="file"/>Modelar título</a>
    <a href={href("/thumbs",{video:v.videoId})}><Icon name="image"/>Modelar miniatura</a>
    <a href={href("/referencias",{video:v.videoId})}><Icon name="search"/>Encontrar referências por texto</a>
    <a href={href("/descoberta",{aba:"miniaturas",q:v.nicheName||v.title.split(" ").slice(0,4).join(" ")})}><Icon name="image"/>Encontrar miniaturas do tema</a>
    <a href={ytVideo(v.videoId)} target="_blank" rel="noreferrer"><Icon name="arrow"/>Abrir no YouTube</a>
    <SaveButton kind="video" id={v.videoId} data={{title:v.title,channelId:v.channelId,channelTitle:v.channelTitle,thumbUrl:v.thumbUrl,views:v.views,durationSec:v.durationSec,publishedAt:v.publishedAt,vph:v.vph,vphLifetime:v.vphLifetime,outlier:v.outlier}}/>
    <SaveButton kind="channel" id={v.channelId} data={{title:v.channelTitle}}/>
   </div></details></div>
   <button className="research-title" onClick={()=>onOpen(v)}>{v.title}</button>
   <a className="research-channel-line" href={href("/analise",{q:v.channelId})}>{v.channelTitle}{v.subs!=null&&` · ${fmtC(v.subs)} inscritos`}</a>
   <div className="research-card-meta">{fmtC(v.views)} visualizações · {fmtAgo(v.publishedAt)}</div>
   <details className="research-why"><summary>{opportunity(v).label} · por quê?</summary><ul>{opportunity(v).reasons.map(reason=><li key={reason}>{reason}</li>)}</ul></details>
  </div>
 </article>;
}

export function VideoDetails({video:v,onClose}:{video:VideoCard;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const node=ref.current;node?.showModal();const previous=document.body.style.overflow;document.body.style.overflow="hidden";return()=>{document.body.style.overflow=previous;};},[]);
 const metric=v.vph??v.vphLifetime;
 return <dialog ref={ref} className="research-detail" onClose={onClose} aria-labelledby="research-detail-title" onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close();}}>
  <div className="research-detail-inner"><header><h2 id="research-detail-title">Detalhes do vídeo</h2><button className="btn ghost" aria-label="Fechar detalhes" onClick={()=>ref.current?.close()}><Icon name="close"/></button></header>
   <div className="research-detail-top"><iframe title={`Prévia: ${v.title}`} src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.videoId)}`} allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
    <dl className="research-detail-metrics"><div><dt>Outlier</dt><dd>{v.outlier==null?"Não calculado":`${fmtC(v.outlier)}×`}</dd></div><div><dt>Visualizações</dt><dd>{fmt(v.views)}</dd></div><div><dt>{v.vph==null?"Views/h · média histórica":"Views/h · ritmo medido"}</dt><dd>{fmtC(metric)}</dd></div><div><dt>Duração</dt><dd>{fmtDur(v.durationSec)}</dd></div></dl>
   </div>
   <details className="research-why"><summary>Por que estudar esta referência?</summary><ul>{opportunity(v).reasons.map(reason=><li key={reason}>{reason}</li>)}</ul><p>A ordenação combina ritmo, idade, amostra e data da coleta. Não prevê viralização ou receita.</p></details>
   <p className="research-data-note">Última coleta: {v.collectedAt?new Date(v.collectedAt).toLocaleString("pt-BR"):"data indisponível"}.</p><h3>{v.title}</h3><p className="muted">{fmt(v.views)} visualizações · {fmtAgo(v.publishedAt)}</p>
   <a className="chan" href={href("/analise",{q:v.channelId})}><Avatar src={v.channelAvatarUrl}/><strong>{v.channelTitle}</strong><span className="muted">{v.subs==null?"Inscritos não disponíveis":`${fmtC(v.subs)} inscritos`}</span></a>
   <div className="research-save-row"><SaveButton kind="video" id={v.videoId} data={{title:v.title,channelId:v.channelId,channelTitle:v.channelTitle,thumbUrl:v.thumbUrl,views:v.views,durationSec:v.durationSec,publishedAt:v.publishedAt,vph:v.vph,vphLifetime:v.vphLifetime,outlier:v.outlier}}/><SaveButton kind="channel" id={v.channelId} data={{title:v.channelTitle}}/></div><section className="research-production-path" aria-label="Da referência à produção"><h4>Da referência ao seu vídeo</h4><p>1 · Estude a abordagem. 2 · Crie seu título e sua capa. 3 · Defina uma abordagem original no Estúdio.</p><ReferenceProject video={v}/></section>
   <p><a href={v.thumbUrl??undefined} target="_blank" rel="noreferrer">Ampliar miniatura original ↗</a></p><h4>Ações rápidas</h4><div className="research-quick-actions" onClick={event=>{if((event.target as Element).closest('a[href^="#"]'))ref.current?.close();}}>
    <a href={ytVideo(v.videoId)} target="_blank" rel="noreferrer"><Icon name="arrow"/>Abrir no YouTube</a>
    <a href={href("/moldes",{video:v.videoId,titulo:v.title})}><Icon name="file"/>Modelar título</a>
    <a href={href("/thumbs",{video:v.videoId})}><Icon name="image"/>Modelar miniatura</a>
    <a href={href("/referencias",{video:v.videoId})}><Icon name="search"/>Encontrar referências por texto</a>
    <a href={href("/descoberta",{aba:"miniaturas",q:v.nicheName||v.title.split(" ").slice(0,4).join(" ")})}><Icon name="image"/>Miniaturas do mesmo tema</a>
    <a href={href("/analise",{q:v.channelId})}><Icon name="channels"/>Analisar canal</a>
   </div><p className="research-data-note">Outlier compara o vídeo à mediana do canal. Quando não há medições entre coletas, o ritmo mostrado é a média desde a publicação. Sem estimativas artificiais de engajamento.</p>
  </div>
 </dialog>;
}

