import type {ExtLibraryStatus} from "@minerador/core";
import {api,panelUrl,state} from "./state";
import {h,spinner} from "./ui";

export interface ReferenceData {
 title:string;collection?:string;channelId?:string;channelTitle?:string;thumbUrl?:string|null;
 views?:number|null;durationSec?:number|null;publishedAt?:string|null;vph?:number|null;vphLifetime?:number|null;outlier?:number|null;metricsCollectedAt?:string;
}
/** Salvar uma referência não mede um canal nem consome quota do YouTube. */
export function libraryControl(kind:"video"|"channel",id:string,data:ReferenceData){
 const root=h("section",{class:"grm-save"}),input=h("input",{class:"grm-input",type:"text",ariaLabel:"Coleção da referência"});
 input.maxLength=80;input.placeholder="Sem coleção ou digite uma nova";
 const listId=`grm-collections-${kind}-${id}`,list=h("datalist",{id:listId});input.setAttribute("list",listId);
 const status=h("p",{class:"grm-note grm-waiting"},spinner(),"Consultando Salvos…");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 const noun=kind==="video"?"Vídeo":"Canal";let saved=false,collection="",loaded=false,busy=false;
 const button=h("button",{class:"grm-btn grm-primary",disabled:true},`Salvar ${noun.toLowerCase()}`);
 // Salvando: indicador girando; salvo: botão verde com um pequeno salto (a marca ✓ vem do CSS).
 const sync=()=>{const unchanged=saved&&input.value.trim()===collection,was=button.classList.contains("grm-saved");button.disabled=!loaded||busy||unchanged;button.classList.toggle("grm-saved",unchanged);button.classList.toggle("grm-pop-in",unchanged&&!was&&loaded);button.classList.toggle("grm-working",busy);
  if(busy)button.replaceChildren(spinner(),"Salvando…");else button.textContent=unchanged?`${noun} salvo`:saved?"Atualizar coleção":`Salvar ${noun.toLowerCase()}`;};
 // Quem digitou antes da resposta chegar não perde o texto.
 let typed=false;
 input.addEventListener("input",()=>{typed=true;sync();});
 const load=async()=>{
  const result=await api<ExtLibraryStatus>("GET",`/api/ext/library?kind=${kind}&id=${encodeURIComponent(id)}`);
  status.classList.remove("grm-waiting");
  if(!result.ok){retry.hidden=false;status.textContent=result.status===404?"Atualize o servidor do Garimpo para salvar referências.":result.error;return;}
  retry.hidden=true;
  loaded=true;saved=result.data.saved;collection=result.data.collection;if(!typed)input.value=collection;
  list.replaceChildren(...result.data.collections.map(name=>h("option",{value:name})));
  status.textContent=saved?"Esta referência já está nos seus Salvos.":"Salvar não consome quota do YouTube.";sync();
 };
 button.addEventListener("click",async()=>{
  if(!loaded||busy)return;busy=true;sync();status.textContent="Salvando…";
  try{
   const result=await api<{saved:boolean}>("POST","/api/ext/library",{kind,id,data:{...data,collection:input.value.trim()}});
   if(result.ok){
    saved=true;collection=input.value.trim();status.textContent="Referência salva nos Salvos do Garimpo.";
    if(kind==="channel")state.savedChannels.add(id);
   }
   else status.textContent=result.error;
  }finally{busy=false;sync();}
 });
 root.append(h("h3",{},"Guardar referência"),h("label",{},"Coleção",input),list,button,status,h("a",{class:"grm-link",href:panelUrl("/#/biblioteca"),target:"_blank"},"Abrir Salvos →"));
 const retry=h("button",{class:"grm-link",onclick:()=>{retry.hidden=true;status.classList.add("grm-waiting");status.replaceChildren(spinner(),"Consultando Salvos…");void load();}},"Tentar conexão novamente");root.append(retry);void load();return root;
}
