import { expect,it } from "vitest";
import { opportunity, RESEARCH_PRESETS, type VideoCard } from "../src";
const now=Date.parse('2026-11-18T12:00:00Z');
const v={videoId:'abcdefghijk',channelId:'channel',channelTitle:'Channel',channelAvatarUrl:null,subs:1000,title:'Test',publishedAt:new Date(now-86400000).toISOString(),durationSec:600,isShort:false,views:100000,outlier:8,vph:100,vphLifetime:100,thumbUrl:null,isFaceless:null,nicheName:null,titleTemplate:null,baselineViews:12500,baselineSample:10,collectedAt:new Date(now).toISOString()} satisfies VideoCard;
it('reduz prioridade de amostras pequenas e medianas baixas, sem premiar outliers inflados',()=>{
 const good=opportunity(v,now);
 const weak=opportunity({...v,baselineSample:2,outlier:100000},now);
 expect(good.score).toBeGreaterThan(weak.score);expect(weak.reliable).toBe(false);
 expect(opportunity({...v,baselineViews:100,outlier:100000},now).score).toBe(weak.score);
});
it('limita o peso do multiplicador e considera idade, medição e frescor',()=>{
 expect(opportunity({...v,outlier:20},now).score).toBe(opportunity({...v,outlier:20000},now).score);
 expect(opportunity({...v,publishedAt:new Date(now-30*86400000).toISOString()},now).score).toBeLessThan(opportunity(v,now).score);
 expect(opportunity({...v,vph:null},now).score).toBeLessThan(opportunity(v,now).score);
 expect(opportunity({...v,collectedAt:null},now).score).toBeLessThan(opportunity(v,now).score);
});
it('explica ausência de dados sem sugerir receita nem crescimento confirmado',()=>{
 const result=opportunity({...v,baselineViews:null,baselineSample:null,collectedAt:null,vph:null},now);
 expect(result.reasons.join(' ')).toContain('não disponível');expect(result.reasons.join(' ')).toContain('sem confirmação de aceleração');
 expect(opportunity({...v,publishedAt:'inválido'},now).score).toBe(0);
});
it('oferece presets distintos sem impor inglês aos demais',()=>{
 expect(RESEARCH_PRESETS.find(p=>p.id==='english')?.criteria).toMatchObject({language:'en',aba:'videos'});
 expect(RESEARCH_PRESETS.find(p=>p.id==='faceless')?.criteria).not.toHaveProperty('language');
});
