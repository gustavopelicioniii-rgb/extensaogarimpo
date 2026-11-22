import { afterEach,beforeEach,expect,it } from "vitest";
import { openMemoryDb,type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { QuotaManager,QuotaExceededError,quotaDay } from "../src/youtube/quota";
import { YouTubeClient,YouTubeApiError } from "../src/youtube/client";
let db:Db;const NOW=new Date('2026-11-18T12:00:00Z');
beforeEach(async()=>{db=await openMemoryDb();await migrate(db);});afterEach(async()=>db.close());
it('renova à meia-noite do Pacífico também durante horário de verão',()=>{
 expect(quotaDay(new Date('2026-07-18T06:59:59Z'))).toBe('2026-07-17');
 expect(quotaDay(new Date('2026-07-18T07:00:00Z'))).toBe('2026-07-18');
 expect(quotaDay(new Date('2026-11-18T07:59:59Z'))).toBe('2026-11-17');
 expect(quotaDay(new Date('2026-11-18T08:00:00Z'))).toBe('2026-11-18');
});
it('reserva atomicamente entre gerenciadores concorrentes, sem ultrapassar teto de nenhum bucket',async()=>{
 const limits={dailyQuota:10,quotaReserve:2,dailySearchQuota:7,searchQuotaReserve:2};
 const attempts=await Promise.allSettled(Array.from({length:30},()=>new QuotaManager(db,limits,()=>NOW).spend(1)));
 expect(attempts.filter(a=>a.status==='fulfilled')).toHaveLength(8);
 expect(attempts.filter(a=>a.status==='rejected').every(a=>a.reason instanceof QuotaExceededError)).toBe(true);
 const searches=await Promise.allSettled(Array.from({length:20},()=>new QuotaManager(db,limits,()=>NOW).spend(1,'search')));
 expect(searches.filter(a=>a.status==='fulfilled')).toHaveLength(5);
 const s=await new QuotaManager(db,limits,()=>NOW).status();expect(s.used).toBe(8);expect(s.search.used).toBe(5);expect(s.available).toBe(0);expect(s.search.available).toBe(0);
});
it('bloqueio de buscas não impede consultas gerais e um novo dia começa com seus próprios saldos',async()=>{
 let now=NOW;const q=new QuotaManager(db,{dailyQuota:100,quotaReserve:0,dailySearchQuota:2,searchQuotaReserve:0},()=>now);
 await q.markExhausted('search');await expect(q.spend(1,'search')).rejects.toBeInstanceOf(QuotaExceededError);await q.spend(1);
 expect((await q.status()).search.blockedByProvider).toBe(true);expect((await q.status()).exhausted).toBe(false);
 now=new Date('2026-11-19T08:00:00Z');const s=await q.status();expect(s.day).toBe('2026-11-19');expect(s.used).toBe(0);expect(s.search.used).toBe(0);expect(s.search.blockedByProvider).toBe(false);
});
it('preserva histórico misto como limite superior, inclusive se processo antigo acrescentar consumo',async()=>{
 const day=quotaDay(NOW);await db.query('insert into quota_ledger(day,units_used) values($1,2050)',[day]);
 const q=new QuotaManager(db,{dailyQuota:10000,quotaReserve:500,dailySearchQuota:100,searchQuotaReserve:5},()=>NOW);
 let s=await q.status();expect(s.used).toBe(2050);expect(s.search.used).toBe(20);expect(s.legacyAccounting).toBe(true);
 await q.spend(1,'search');await q.spend(2);await db.query('update quota_ledger set units_used=2150 where day=$1',[day]);
 s=await q.status();expect(s.used).toBe(2152);expect(s.search.used).toBe(22);expect(q.consumed()).toEqual({general:2,search:1});
 expect((await db.query<{units_used:number}>('select units_used from quota_ledger where day=$1',[day])).rows[0]?.units_used).toBe(2150);
});
it('valida consumo e limites antes de qualquer débito',async()=>{
 const q=new QuotaManager(db,{dailyQuota:5,quotaReserve:0},()=>NOW);
 for(const n of [0,-1,.5,NaN,2147483648])await expect(q.spend(n)).rejects.toThrow();
 await expect(q.spend(6)).rejects.toBeInstanceOf(QuotaExceededError);expect((await q.status()).used).toBe(0);
 await expect(new QuotaManager(db,{dailyQuota:1.5,quotaReserve:0},()=>NOW).spend(1)).rejects.toThrow();
});
it('mantém bloqueio legado sem apagar o consumo e não faz requisição depois de esgotar a reserva',async()=>{
 await db.query('insert into quota_ledger(day,units_used,exhausted) values($1,123,true)',[quotaDay(NOW)]);
 const q=new QuotaManager(db,{dailyQuota:10000,quotaReserve:0},()=>NOW);let calls=0;
 const yt=new YouTubeClient({apiKey:'fake',quota:q,fetchImpl:(async()=>{calls++;return Response.json({items:[]});}) as typeof fetch});
 await expect(yt.searchVideoPage({q:'cars'})).rejects.toBeInstanceOf(QuotaExceededError);
 await expect(yt.channelsByIds(['x'])).rejects.toBeInstanceOf(QuotaExceededError);
 expect(calls).toBe(0);expect((await q.status()).used).toBe(123);expect((await q.status()).search.used).toBe(1);
});
it('coalesce leituras simultâneas idênticas, mas chamadas posteriores e páginas diferentes são cobradas',async()=>{
 let calls=0;let release!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve;});
 const fetcher=(async()=>{calls++;await barrier;return Response.json({items:[],nextPageToken:undefined});}) as typeof fetch;
 const q1=new QuotaManager(db,{dailyQuota:100,quotaReserve:0},()=>NOW),q2=new QuotaManager(db,{dailyQuota:100,quotaReserve:0},()=>NOW);
 const a=new YouTubeClient({apiKey:'fake',quota:q1,fetchImpl:fetcher}),b=new YouTubeClient({apiKey:'fake',quota:q2,fetchImpl:fetcher});
 const first=a.searchVideoPage({q:'cars'}),second=b.searchVideoPage({q:'cars'});release();await Promise.all([first,second]);expect(calls).toBe(1);
 await a.searchVideoPage({q:'cars'});await a.searchVideoPage({q:'cars'},'next');expect(calls).toBe(3);expect((await q1.status()).search.used).toBe(3);expect((await q1.status()).used).toBe(0);
});
it('retries de rate limit custam chamadas e não bloqueiam o dia, mas quotaExceeded bloqueia só seu bucket',async()=>{
 const q=new QuotaManager(db,{dailyQuota:100,quotaReserve:0},()=>NOW);let calls=0;
 const rate=(async()=>{calls++;return Response.json({error:{message:'temporário',errors:[{reason:'rateLimitExceeded'}]}},{status:403});}) as typeof fetch;
 const yt=new YouTubeClient({apiKey:'fake',quota:q,fetchImpl:rate,sleep:async()=>undefined});
 await expect(yt.searchVideoPage({q:'cars'})).rejects.toBeInstanceOf(YouTubeApiError);expect(calls).toBe(3);expect((await q.status()).search.used).toBe(3);expect((await q.status()).search.blockedByProvider).toBe(false);
 const exhausted=new YouTubeClient({apiKey:'fake',quota:q,fetchImpl:(async()=>Response.json({error:{errors:[{reason:'quotaExceeded'}]}},{status:403})) as typeof fetch});
 await expect(exhausted.searchVideoPage({q:'different'})).rejects.toBeInstanceOf(QuotaExceededError);
 expect((await q.status()).search.blockedByProvider).toBe(true);await q.spend(1);expect((await q.status()).used).toBe(1);
});
