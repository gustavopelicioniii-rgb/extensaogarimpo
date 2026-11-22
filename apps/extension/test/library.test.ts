// @vitest-environment happy-dom
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {libraryControl} from "../src/content/library";
import {DEFAULT_FILTERS,applyFilters,type Row,openFilters,renderFilters} from "../src/content/filters";
import {faceLabel,paceLabel,audioCode} from "../src/shared/evidence";
import {state} from "../src/content/state";
import {DEFAULT_SETTINGS} from "../src/shared/settings";
import {clipText} from "../src/shared/parse";
const settle=async()=>{await new Promise(r=>setTimeout(r,0));};
beforeEach(()=>{document.body.replaceChildren();state.dead=false;state.settings={...DEFAULT_SETTINGS};state.data.clear();});
afterEach(()=>vi.unstubAllGlobals());
describe("salvamento na Biblioteca",()=>{
 it("confirma a gravação e preserva coleção; erros não recebem rótulo salvo",async()=>{
  const sendMessage=vi.fn().mockResolvedValueOnce({ok:true,data:{saved:false,collection:"",collections:["Carros"]}}).mockResolvedValueOnce({ok:false,status:503,error:"Sem conexão"}).mockResolvedValueOnce({ok:true,data:{saved:true}});
  vi.stubGlobal("chrome",{runtime:{sendMessage}});
  const root=libraryControl("video","outside0001",{title:"<img> Reference"});document.body.append(root);await settle();
  const input=root.querySelector('input')!;input.value="Carros";input.dispatchEvent(new Event('input'));
  const button=root.querySelector('button')!;button.click();expect(button.disabled).toBe(true);await settle();expect(root.textContent).toContain("Sem conexão");expect(button.textContent).toBe("Salvar vídeo");
  button.click();await settle();expect(button.textContent).toBe("Vídeo salvo");expect(sendMessage.mock.calls[2]![0]).toMatchObject({method:"POST",path:"/api/ext/library",body:{data:{title:"<img> Reference",collection:"Carros"}}});
  expect(root.querySelector('img')).toBeNull();expect(root.querySelector('a')!.href).toContain('/#/biblioteca');
 });
 it("reconhece referência salva e mantém botão desativado quando a API antiga não suporta Biblioteca",async()=>{
  const sendMessage=vi.fn().mockResolvedValueOnce({ok:true,data:{saved:true,collection:"Carros",collections:["Carros"]}}).mockResolvedValueOnce({ok:false,status:404,error:"not found"});vi.stubGlobal('chrome',{runtime:{sendMessage}});
  const saved=libraryControl('channel','UC'+'a'.repeat(22),{title:'Canal'});document.body.append(saved);await settle();expect(saved.querySelector('button')!.textContent).toBe('Canal salvo');expect(saved.querySelector('input')!.value).toBe('Carros');
  const old=libraryControl('video','outside0001',{title:'Teste'});document.body.append(old);await settle();expect(old.querySelector('button')!.disabled).toBe(true);expect(old.textContent).toContain('Atualize o servidor');
 });
});
const row=(over:Partial<Row>={}):Row=>({id:'outside0001',order:0,title:'Classic cars',channel:'Reference',isShort:false,durationSec:600,views:10000,publishedAt:'2026-10-01T12:00:00Z',subs:1000,outlier:2,viewsPerSub:10,vph:20,tracked:true,audioLanguage:'en-US',...over});
it("filtra 60/90 dias, formato e idioma declarado sem deduzir áudio pelo título",()=>{
 const now=new Date('2026-11-18T12:00:00Z'),rows=[row(),row({id:'old00000001',publishedAt:'2026-09-01T12:00:00Z'}),row({id:'short000001',isShort:true,durationSec:40,audioLanguage:'pt-BR'}),row({id:'unknown0001',audioLanguage:null,title:'English title'})];
 expect(applyFilters(rows,{...DEFAULT_FILTERS,published:'60d',audioLanguage:'en'},false,now).map(r=>r.id)).toEqual(['outside0001']);
 expect(applyFilters(rows,{...DEFAULT_FILTERS,published:'90d',audioLanguage:'en'},false,now)).toHaveLength(2);
 expect(applyFilters(rows,{...DEFAULT_FILTERS,format:'shorts'},true,now).map(r=>r.id)).toEqual(['short000001']);
 expect(applyFilters([row({durationSec:null})],{...DEFAULT_FILTERS,format:'long'},false,now)).toHaveLength(0);
 expect(applyFilters(rows,{...DEFAULT_FILTERS,audioLanguage:'de'},false,now)).toHaveLength(0);
 expect(applyFilters(rows,{...DEFAULT_FILTERS,audioLanguage:'en',includeUnknownAudio:true},false,now)).toHaveLength(3);expect(audioCode('DE-de')).toBe('de');
});
it("não reconstrói a grade a cada mutação, preservando o formulário aberto",()=>{
 openFilters();const grid=document.querySelector('.grm-fgrid')!,marker=document.createElement('div');grid.append(marker);renderFilters();expect(grid.contains(marker)).toBe(true);
});
it("distingue hipótese de revisão e velocidade zero medida de média",()=>{
 expect(()=>encodeURIComponent(clipText('a'.repeat(149)+'😀',150))).not.toThrow();
 expect(faceLabel({isFaceless:true,facelessSource:'ai'} as never)).toBe('Hipótese: sem rosto');
 expect(faceLabel({isFaceless:true} as never,{status:'verified'} as never)).toBe('Revisado: sem rosto');
 expect(faceLabel(null)).toContain('indeterminado');expect(paceLabel({vph:0} as never)).toContain('medidas');expect(paceLabel(undefined)).toContain('médias');
});
