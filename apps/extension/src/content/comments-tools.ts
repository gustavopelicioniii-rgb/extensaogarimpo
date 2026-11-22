import { summarizeComments } from "@minerador/core";
import { copyText, h, toast } from "./ui";

const THREADS = "ytd-comments ytd-comment-view-model, ytd-comments ytd-comment-renderer";
export function loadedComments(root: ParentNode = document) {
  const unique = new Set<Element>();
  return [...root.querySelectorAll(THREADS)].flatMap(node => {
    const content = node.querySelector("#content-text, yt-attributed-string#content");
    const text = content?.textContent?.trim().slice(0, 4000);
    if (!content || !text || unique.has(content)) return [];
    unique.add(content);
    return [{node:content,text}];
  }).slice(0,500);
}

export function openComments(mode: "filter" | "analysis", options: { filter: boolean; analysis: boolean; select: boolean }) {
  document.getElementById("grm-comments-tools")?.remove();
  const launch = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const dialog = h("dialog",{id:"grm-comments-tools",class:"grm-creator-dialog",ariaLabel:"Comentários do vídeo"});
  dialog.addEventListener("close",()=>{dialog.remove();if(launch?.isConnected)launch.focus();});
  const input=h("input",{class:"grm-input",type:"search",ariaLabel:"Buscar nos comentários"});input.placeholder="Palavra ou frase";
  const questions=h("input",{type:"checkbox",ariaLabel:"Só perguntas"});
  const count=h("p",{class:"grm-note"});count.setAttribute("role","status");
  const output=h("div",{class:"grm-comment-results"});
  const selected=new Set<Element>();
  const read=()=>loadedComments();
  let comments=read(), shown=comments;
  const searchText=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
  const copy=async(text:string)=>toast(await copyText(text)?"Comentários copiados.":"Não foi possível copiar os comentários.");
  const copySelection=h("button",{class:"grm-btn",type:"button",onclick:()=>void copy(comments.filter(c=>selected.has(c.node)).map(c=>c.text).join("\n\n"))},"Copiar selecionados");
  const syncCopy=()=>{copySelection.disabled=!comments.some(c=>selected.has(c.node));};
  const render=()=>{
    const query=searchText(input.value.trim());
    shown=comments.filter(c=>(!query||searchText(c.text).includes(query))&&(!questions.checked||c.text.includes("?")));
    syncCopy();
    count.textContent=`${shown.length} de ${comments.length} comentários carregados nesta página.`;
    if(!comments.length){
      output.replaceChildren(h("p",{},"Role até os comentários do YouTube, aguarde carregar e clique em Atualizar amostra."));
      return;
    }
    if(mode==="analysis"){
      const {sentiments,repeated,questions:ideas}=summarizeComments(shown.map(c=>c.text));
      output.replaceChildren(
        h("p",{},"Estimativa por palavras em português, inglês e espanhol. Ironia e tom ambíguo podem escapar."),
        h("p",{},`${sentiments.positive} positivos · ${sentiments.negative} negativos · ${sentiments.mixed} mistos · ${sentiments.unclear} sem sinal claro`),
        h("h3",{},"Assuntos recorrentes"),
        h("p",{},repeated.map(([term,n])=>`${term} (${n})`).join(" · ")||"Sem termos recorrentes nesta amostra."),
        h("h3",{},"Perguntas para próximos vídeos"),
        ideas.length?h("ul",{},...ideas.map(idea=>h("li",{},idea))):h("p",{},"Nenhuma pergunta explícita na amostra."),
      );
      return;
    }
    output.replaceChildren(...shown.slice(0,100).map(c=>{
      const checkbox=h("input",{type:"checkbox",ariaLabel:"Selecionar comentário"});
      checkbox.checked=selected.has(c.node);
      checkbox.addEventListener("change",()=>{if(checkbox.checked)selected.add(c.node);else selected.delete(c.node);syncCopy();});
      const go=h("button",{class:"grm-btn",type:"button",onclick:()=>{
        if(!c.node.isConnected){toast("Atualize a amostra para localizar esse comentário.");return;}
        dialog.close();c.node.scrollIntoView({block:"center"});c.node.classList.add("grm-comment-target");
        setTimeout(()=>c.node.classList.remove("grm-comment-target"),2500);
      }},"Ver original");
      return h("article",{class:"grm-comment-item"},h("p",{},c.text),h("div",{class:"grm-actions"},options.select?h("label",{},checkbox," Selecionar"):null,h("button",{class:"grm-btn",type:"button",onclick:()=>void copy(c.text)},"Copiar"),go));
    }));
    if(!shown.length)output.append(h("p",{},"Nenhum comentário corresponde ao filtro."));
    if(shown.length>100)output.append(h("p",{},"Exibindo os primeiros 100. Refine a busca para ver outros comentários."));
  };
  input.addEventListener("input",render);questions.addEventListener("change",render);
  const refresh=h("button",{class:"grm-btn",type:"button",onclick:()=>{comments=read();for(const item of selected)if(!comments.some(c=>c.node===item))selected.delete(item);render();}},"Atualizar amostra");
  const changeMode=h("button",{class:"grm-btn",type:"button",onclick:()=>{
    mode=mode==="analysis"?"filter":"analysis";changeMode.textContent=mode==="analysis"?"Ver comentários":"Ver análise";render();
  }},mode==="analysis"?"Ver comentários":"Ver análise");
  dialog.append(h("header",{},h("h2",{},"Comentários do vídeo"),h("button",{class:"grm-btn",type:"button",onclick:()=>dialog.close()},"Fechar")));
  if (options.filter) dialog.append(h("div",{class:"grm-actions"},input,h("label",{},questions," Só perguntas")));
  dialog.append(h("div",{class:"grm-actions"},refresh,options.select?copySelection:null,options.analysis?changeMode:null),count,output);
  document.body.append(dialog);dialog.showModal();render();
}

