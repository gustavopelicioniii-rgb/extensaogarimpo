import {useState} from "react";
import {api,useApi} from "../lib";
import {useTasks} from "../components";

type Settings={provider?:string;localModel?:string|null;configured:boolean;freeOnly:boolean;settings:{model:string;dailyLimit:number;batchLimit:number};quota:{used:number;limit:number;remaining:number;day:string};scope:string};
type Model={id:string;name:string;vision:boolean};

export function FreeAiPanel(){
 const {start,tasks,version}=useTasks();
 const current=useApi<Settings>(`/api/ai/settings?v=${version}`);
 const models=useApi<{items:Model[]}>("/api/ai/models");
 const [draft,setDraft]=useState<Settings["settings"]|null>(null);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const data=current.data,settings=draft??data?.settings;
 const active=tasks.some(task=>["queued","running"].includes(task.status));
 const action=async(work:()=>Promise<unknown>,success:string)=>{
  setBusy(true);setMessage("");
  try{await work();setMessage(success);current.reload();}
  catch(e){setMessage((e as Error).message);}
  finally{setBusy(false);}
 };
 if(data?.provider==="ollama")return <section className="panel config-card free-ai-panel">
  <h2>Modelo local · Ollama</h2>
  <p>Classifica canais (nicho, formato e hipótese de rosto pelas capas) neste computador, sem custo e sem limite diário. Em processador comum, cada canal leva cerca de 1 a 2 minutos.</p>
  <div className="free-ai-status"><strong>Modelo {data.localModel}</strong><span>Grátis · sem limite diário · roda só no painel local</span></div>
  <div className="workbench-actions">
   <button className="btn" disabled={busy} onClick={()=>void action(()=>api("/api/ai/test",{method:"POST"}),"O modelo local respondeu no formato esperado.")}>Testar modelo local</button>
   <button className="btn primary" disabled={busy||active} onClick={()=>void action(()=>start("classify"),"Lote de classificação iniciado. Acompanhe o andamento nas tarefas.")}>Classificar próximo lote</button>
  </div>
  <details><summary>Como funciona</summary>
   <p>O avatar e as capas recentes vão juntos numa grade para o modelo de visão. A resposta é uma hipótese: resultados com confiança baixa entram na fila de revisão.</p>
   <p>Para classificar a base inteira de uma vez, rode no terminal <code>npm run worker -- ai classify --limit 2000</code> e deixe o computador ligado.</p>
  </details>
  {message&&<p role="status">{message}</p>}
  <p className="muted">Configurado por <code>AI_PROVIDER=ollama</code> e <code>OLLAMA_MODEL</code> no <code>.env</code>. Para voltar ao OpenRouter, troque para <code>openrouter-free</code>.</p>
 </section>;
 return <section className="panel config-card free-ai-panel">
  <h2>OpenRouter · somente modelos gratuitos</h2>
  <p>Classifique canais, estude títulos e escreva roteiros. Modelos pagos e fallback pago estão bloqueados.</p>
  {!data?<p role={current.error?"alert":"status"}>{current.error??"Consultando configuração…"}</p>:<>
   <div className="free-ai-status"><strong>{data.configured?"Chave do OpenRouter configurada":"Aguardando OPENROUTER_API_KEY no servidor"}</strong><span>{data.quota.used} de {data.quota.limit} tentativas hoje · {data.quota.remaining} disponíveis</span></div>
   {settings&&<form onSubmit={e=>{e.preventDefault();void action(()=>api("/api/ai/settings",{method:"PUT",body:settings}),"Configuração gratuita salva.");}}>
    <div className="free-ai-fields">
     <label>Modelo gratuito<select className="select" value={settings.model} onChange={e=>setDraft({...settings,model:e.target.value})} disabled={busy||!models.data}>
      {!models.data?.items.some(model=>model.id===settings.model)&&<option value={settings.model}>{settings.model}</option>}
      {models.data?.items.map(model=><option key={model.id} value={model.id}>{model.name}{model.vision?" · aceita imagens":" · texto"}</option>)}
     </select></label>
     <label>Máximo local de chamadas por dia<input className="input" type="number" min={1} max={50} value={settings.dailyLimit} onChange={e=>setDraft({...settings,dailyLimit:Number(e.target.value)})}/></label>
     <label>Canais por lote de teste<input className="input" type="number" min={1} max={5} value={settings.batchLimit} onChange={e=>setDraft({...settings,batchLimit:Number(e.target.value)})}/></label>
    </div>
    <button className="btn" disabled={busy||!models.data}>Salvar configuração</button>
   </form>}
   {models.error&&<p role="alert">{models.error}</p>}
   <div className="workbench-actions">
    <button className="btn" disabled={busy||!data.configured||!data.quota.remaining} onClick={()=>void action(()=>api("/api/ai/test",{method:"POST"}),"Teste gratuito concluído com custo estimado de US$ 0.")}>Testar conexão gratuita</button>
    <button className="btn primary" disabled={busy||active||!data.configured||!data.quota.remaining} onClick={()=>void action(()=>start("classify"),"Lote de classificação iniciado. Acompanhe o andamento nas tarefas.")}>Classificar lote de teste</button>
   </div>
   <details><summary>Como funciona o modo gratuito</summary>
    <p>O preço é verificado antes de cada chamada e o provedor recebe um teto de preço zero. Geração paga de imagem, áudio e chamadas ao Claude ficam desativadas. Voz local e referências continuam disponíveis.</p>
    <p>Em modelos sem visão, o rosto permanece indeterminado. Falta de capacidade ou limite do OpenRouter interrompe o lote.</p>
    <p>Contador de {data.quota.day}, com virada às 00h UTC. {data.scope}</p>
   </details>
  </>}
  {message&&<p role="status">{message}</p>}
  <p className="muted">Use uma chave de inferência em <code>OPENROUTER_API_KEY</code> no servidor. Reinicie ou publique após configurar.</p>
  <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">Abrir chaves do OpenRouter ↗</a>
 </section>;
}
