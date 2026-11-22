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
