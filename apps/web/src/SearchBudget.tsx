import { href, useApi, ago, fmt } from "./lib";
import type { Overview } from "@minerador/core";
import { useEffect } from "react";
export function SearchBudget() {
 const {data,error,reload}=useApi<Overview>("/api/overview");
 useEffect(()=>{window.addEventListener("garimpo:quota",reload);return()=>window.removeEventListener("garimpo:quota",reload);},[reload]);
 const q=data?.quota;
 return <details className="search-budget"><summary>{q?`${q.search?fmt(q.search.available)+" buscas · ":""}${fmt(q.available)} unidades gerais disponíveis`:"Dados disponíveis e cota do YouTube"}</summary>{data&&q?<>
 <p>{fmt(data.counts.videos)} vídeos na base · última coleta {ago(data.lastRefreshAt)}.</p>
 <p><strong>Buscas no YouTube:</strong> {q.search?`${fmt(q.search.used)} de ${fmt(q.search.limit)} chamadas contabilizadas · reserva ${fmt(q.search.reserve)} · ${fmt(q.search.available)} disponíveis`:"Reinicie o servidor para carregar o limite separado."}{q.search?.exhausted&&" Limite de buscas indisponível hoje."}</p>
 <p><strong>Consultas gerais:</strong> {fmt(q.used)} de {fmt(q.limit)} unidades contabilizadas · reserva {fmt(q.reserve??0)} · {fmt(q.available)} disponíveis.{q.exhausted&&" Limite geral indisponível hoje."}</p>
 <p>Estimativa local do Garimpo, com os limites configurados. Uso da mesma chave em outros programas pode reduzir o saldo real. Renovação à meia-noite do Pacífico · dia {q.day}.</p>
 {q.legacyAccounting&&<p>O consumo anterior misturava buscas e consultas. O saldo inicial é conservador até a próxima renovação; o histórico foi preservado.</p>}
 </>:<p>{error?"Não foi possível consultar a cota agora.":"Consultando a base…"}</p>}<p>Cada página de pesquisa e tentativa enviada consome uma chamada de busca. Detalhar vídeos/canais usa o limite geral. Leituras idênticas simultâneas no mesmo processo compartilham a requisição. Consultar a base e favoritos não inicia coleta externa.</p><a href={href("/configuracoes",{secao:"regras"})}>Ajustar limites de cota</a></details>;
}
