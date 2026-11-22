import { findDisclosures, formatTimestamp, readTimestamp } from "@minerador/core";
import { copyText, h, toast } from "./ui";

function playerVideo(activeShort: boolean) {
  return activeShort
    ? document.querySelector<HTMLVideoElement>("ytd-reel-video-renderer[is-active] video, ytd-shorts video.video-stream")
    : document.querySelector<HTMLVideoElement>("#movie_player video");
}

export function timelineTools(videoId: string, short: boolean) {
  const field=h("input",{class:"grm-input",type:"text",ariaLabel:"Ir para o tempo"});field.placeholder="Tempo, ex. 2:35";
  const seek=(when:number,relative=false)=>{
    const video=playerVideo(short);
    if(!video||!Number.isFinite(video.duration)){toast("Abra um vídeo gravado e aguarde carregar.");return;}
    video.currentTime=Math.min(video.duration,Math.max(0,when+(relative?video.currentTime:0)));
  };
  const go=()=>{const at=readTimestamp(field.value.trim());if(at===null)toast("Informe um tempo no formato m:ss ou h:mm:ss.");else seek(at);};
  field.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();go();}});
  return h("details",{class:"grm-secondary"},h("summary",{},"Linha do tempo"),
    h("div",{class:"grm-actions"},
      h("button",{class:"grm-btn",type:"button",onclick:()=>seek(-10,true)},"Voltar 10 s"),
      h("button",{class:"grm-btn",type:"button",onclick:()=>seek(10,true)},"Avançar 10 s"),
      h("button",{class:"grm-btn",type:"button",onclick:async()=>{
        const video=playerVideo(short);
        if(!video||!Number.isFinite(video.duration)){toast("Abra um vídeo gravado e aguarde carregar.");return;}
        const t=Math.floor(video.currentTime);
        const ok=await copyText(`https://www.youtube.com/watch?v=${videoId}&t=${t}s`);
        toast(ok?`Link copiado a partir de ${formatTimestamp(t)}.`:"Não foi possível copiar o link.");
      }},"Copiar link com tempo")),
    h("div",{class:"grm-actions"},field,h("button",{class:"grm-btn",type:"button",onclick:go},"Ir para o tempo")));
}

export function sponsorshipEvidence() {
  const box=h("div",{},h("p",{class:"grm-note"},"Abra a descrição do vídeo e clique em Verificar descrição."));
  const run=()=>{
    const description=document.querySelector("#description-inline-expander #expanded, ytd-watch-metadata #description-inline-expander");
    const evidence=findDisclosures(description?.textContent??"");
    const message=description?.textContent?.trim()?"Nenhuma divulgação reconhecida no texto visível da descrição.":"Abra a descrição do vídeo e tente novamente.";
    box.replaceChildren(evidence.length?h("ul",{},...evidence.map(line=>h("li",{},line))):h("p",{class:"grm-note"},message));
  };
  return h("details",{class:"grm-secondary"},h("summary",{},"Divulgações de patrocínio"),h("button",{class:"grm-btn",type:"button",onclick:run},"Verificar descrição"),box,
    h("p",{class:"grm-note"},"Fonte: descrição pública. Contratos e pagamentos dependem de informação do criador."));
}

type Card = { title:string; subtitle:string; metrics:[string,string][]; footer:string; filename:string };
export function downloadMetricCard(card: Card) {
  const canvas=document.createElement("canvas");canvas.width=1000;canvas.height=400;
  const ctx=canvas.getContext("2d");if(!ctx){toast("Não foi possível criar a imagem.");return;}
  ctx.fillStyle="#fff";ctx.fillRect(0,0,1000,400);
  ctx.fillStyle="#162b8e";ctx.fillRect(0,0,1000,66);
  ctx.fillStyle="#fff";ctx.font="bold 24px sans-serif";ctx.fillText("Garimpo",32,42);
  ctx.fillStyle="#1b2641";ctx.font="bold 32px sans-serif";ctx.fillText(card.title,32,119,936);
  ctx.font="20px sans-serif";ctx.fillText(card.subtitle,32,156,936);
  const step=936/card.metrics.length;
  card.metrics.forEach(([label,value],i)=>{
    const x=32+step*i;
    ctx.fillStyle="#edf1fc";ctx.fillRect(x,192,step-10,113);
    ctx.fillStyle="#263867";ctx.font="18px sans-serif";ctx.fillText(label,x+14,227,step-32);
    ctx.font="bold 32px sans-serif";ctx.fillText(value,x+14,273,step-32);
  });
  ctx.fillStyle="#405071";ctx.font="18px sans-serif";ctx.fillText(card.footer,32,360,936);
  const anchor=h("a",{href:canvas.toDataURL("image/png")});anchor.download=card.filename;anchor.click();
  toast("Imagem pronta para download.");
}

