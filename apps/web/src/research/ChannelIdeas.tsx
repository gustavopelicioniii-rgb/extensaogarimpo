import {href} from '../lib';
import type {VideoCard} from '@minerador/core';
export function ChannelIdeas(_props:{onOpen:(video:VideoCard)=>void}){
 return <section className="panel pad"><h2>Ainda não escolheu um nicho?</h2><p>Encontre temas a partir dos vídeos da sua base, com referências, limites da amostra e um briefing para começar.</p><a className="btn primary" href={href('/oportunidades')}>Encontrar uma oportunidade</a></section>;
}
