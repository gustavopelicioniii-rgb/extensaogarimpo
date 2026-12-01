import {expect,it} from "vitest";
import {parseResearchIntent} from "../src/research-intent";
it("extrai critérios explícitos e preserva o tema para revisão",()=>{
 const result=parseResearchIntent("Quero vídeos longos sem rosto em inglês sobre carros antigos nos últimos 60 dias com até 10 mil inscritos");
 expect(result.criteria).toMatchObject({aba:"videos",faceless:"1",language:"en",days:"60",maxSubs:"10000",q:"carros antigos"});
 expect(result.method).toBe("regras-locais-v1");
});
it("permite outros idiomas, números e formatos sem supor monetização",()=>{
 const result=parseResearchIntent("Shorts em alemão sobre motores com mais de 1,5 milhão visualizações");
 expect(result.criteria).toMatchObject({aba:"shorts",language:"de",minViews:"1500000",q:"motores"});
 expect(parseResearchIntent("canais novos em russo ganhando em dólar").warnings[0]).toMatch(/não podem ser confirmados/);
 expect(parseResearchIntent("woodworking").criteria).not.toHaveProperty("language");
});

import {buildAiIntent,rulesSearchIntent,type AiIntentFields} from "../src/research-intent";
const fields=(patch:Partial<AiIntentFields>):AiIntentFields=>({target:"channels",searchTerms:["car review"],language:null,region:null,maxChannelAgeDays:null,periodDays:null,minViews:null,minSubs:null,maxSubs:null,faceless:null,...patch});
it("monta a busca externa de canais com os termos da IA unidos por OU",()=>{
 const r=buildAiIntent("quero canais com menos de 90 dias em inglês que falam sobre carros e motos",fields({searchTerms:["car review","motorcycle review","car review"],language:"en",maxChannelAgeDays:90}),"gemma3:4b");
 expect(r.method).toBe("ia");
 expect(r.model).toBe("gemma3:4b");
 expect(r.searchTerms).toEqual(["car review","motorcycle review"]);
 expect(r.criteria).toMatchObject({aba:"canais",fonte:"youtube",q:"car review | motorcycle review",language:"en",maxAge:"90",days:"90"});
 expect(r.explanations.join(" ")).toMatch(/inglês/);
 expect(r.estimatedUnits).toBeGreaterThan(100);
});
it("descarta valores fora da lista, ordena inscritos e cobre o que a IA deixou passar",()=>{
 const r=buildAiIntent("vídeos sem rosto dos últimos 7 dias com até 5 mil inscritos",fields({target:"videos",language:"xx",region:"zz",minSubs:9000,maxSubs:100,faceless:true}),"m");
 expect(r.criteria.language).toBeUndefined();
 expect(r.criteria.country).toBeUndefined();
 expect(r.criteria).toMatchObject({aba:"videos",minSubs:"100",maxSubs:"9000",faceless:"1",days:"7"});
 const channels=buildAiIntent("canais dark de terror",fields({faceless:true,searchTerms:['terror "stories" | x']}),"m");
 expect(channels.criteria.faceless).toBeUndefined();
 expect(channels.criteria.q).toBe("terror stories x");
 expect(channels.warnings.join(" ")).toMatch(/sem rosto/i);
});
it("sem IA, as regras locais também levam a pesquisa ao YouTube",()=>{
 const r=rulesSearchIntent("canais com menos de 3 meses em inglês sobre carros");
 expect(r.method).toBe("regras-locais-v1");
 expect(r.criteria).toMatchObject({aba:"canais",fonte:"youtube",language:"en",maxAge:"90"});
 expect(r.criteria.q).toMatch(/carros/);
});
it("canal novo vale até 3 anos quando o pedido não diz a idade",()=>{
 const r=buildAiIntent("canais em inglês sobre carros e motos",fields({searchTerms:["car review","motorcycle review"],language:"en"}),"m");
 expect(r.criteria).toMatchObject({aba:"canais",maxAge:"1095",days:"90"});
 expect(r.explanations).toContain("Canais criados há no máximo 3 anos");
 expect(r.estimatedUnits).toBe(220);
 expect(rulesSearchIntent("canais novos de culinária").criteria.maxAge).toBe("1095");
 expect(buildAiIntent("vídeos de carros",fields({target:"videos"}),"m").criteria.maxAge).toBeUndefined();
});
