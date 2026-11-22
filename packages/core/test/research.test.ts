import { describe, expect, it } from "vitest";
import { csvCell, researchKeywords, type VideoCard } from "../src";
const now=Date.parse("2026-11-18T12:00:00Z");
const video=(title:string,days:number,extra:Partial<VideoCard>={}):VideoCard=>({videoId:String(days),channelId:"channel",channelTitle:"Channel",channelAvatarUrl:null,subs:null,title,publishedAt:new Date(now-days*86400000).toISOString(),durationSec:600,isShort:false,views:100,outlier:null,vph:null,vphLifetime:2,thumbUrl:null,isFaceless:null,nicheName:null,titleTemplate:null,...extra});
describe("palavras-chave da amostra",()=>{
 it("conta cada termo uma vez por vídeo, separa períodos e ignora futuro/antigos",()=>{
  const result=researchKeywords([video("Truck truck racing",1),video("Truck restoration",31),video("Truck future",-1),video("Truck old",60)],30,now);
  expect(result.find(row=>row.term==="truck")).toMatchObject({videos:1,previousVideos:1,views:100,pace:2});
  expect(result.some(row=>row.term==="old"||row.term==="future")).toBe(false);
 });
 it("mantém Unicode, reconhece perguntas completas e prefere ritmo medido",()=>{
  const result=researchKeywords([video("Como restaurar caminhões antigos?",2,{vph:7,vphLifetime:99}),video("Почему старые автомобили?",3)],30,now);
  expect(result.find(row=>row.term==="Como restaurar caminhões antigos?")).toMatchObject({question:true,pace:7});
  expect(result.find(row=>row.term==="caminhões")?.question).toBe(false);
  expect(result.find(row=>row.term==="автомобили")).toBeDefined();
 });
 it("inclui a borda no período anterior, não cria termos só antigos e não soma dados ausentes",()=>{
  const result=researchKeywords([video("Truck restoration",30),video("Truck racing",2,{views:null,vph:null,vphLifetime:null})],30,now);
  expect(result.find(row=>row.term==="truck")).toMatchObject({videos:1,previousVideos:1,views:0,pace:0});
  expect(result.find(row=>row.term==="restoration")).toBeUndefined();
 });
});
describe("CSV exportável",()=>{
 it("escapa aspas, vírgulas, quebras e células nulas",()=>{
  expect(csvCell('Título, "especial"\nparte 2')).toBe('"Título, ""especial""\nparte 2"');
  expect(csvCell(null)).toBe('""');expect(csvCell(42)).toBe('"42"');
 });
 it.each(["=HYPERLINK(\"evil\")","+1+1","-2+3","@SUM(A1)","  =1+1"])("neutraliza fórmula %s",value=>expect(csvCell(value)).toBe('"\''+value.replace(/"/g,'""')+'"'));
});
