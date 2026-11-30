import type { Db } from "../db/client";

export type QuotaBucket = "general" | "search";
/** O reset do Google usa o Pacífico, incluindo horário de verão. */
export function quotaDay(now:Date):string {
 return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
}
export class QuotaExceededError extends Error {
 constructor(message:string,readonly bucket:QuotaBucket="general"){super(message);this.name="QuotaExceededError";}
}
export interface BucketStatus {
 used:number;limit:number;reserve:number;available:number;exhausted:boolean;blockedByProvider:boolean;legacyUsed:number;
}
export interface QuotaStatus extends BucketStatus {
 day:string;search:BucketStatus;estimateOnly:true;legacyAccounting:boolean;
}
export interface QuotaLimits {
 dailyQuota:number;quotaReserve:number;dailySearchQuota?:number;searchQuotaReserve?:number;
}
/** Reservas condicionais em uma única instrução SQL, coordenadas pelo Postgres. */
export class QuotaManager {
 private readonly totals={general:0,search:0};
 consumed(){return {...this.totals};}
 constructor(private readonly db:Db,private readonly limits:QuotaLimits,private readonly clock:()=>Date=()=>new Date()){}
 get requestScope():object{return this.db;}
 private bounds(bucket:QuotaBucket){
  const limit=bucket==="search"?(this.limits.dailySearchQuota??100):this.limits.dailyQuota;
  const reserve=bucket==="search"?(this.limits.searchQuotaReserve??5):this.limits.quotaReserve;
  if(!Number.isSafeInteger(limit)||limit<0||limit>2147483647||!Number.isSafeInteger(reserve)||reserve<0||reserve>2147483647)throw new Error("Limite/reserva de cota inválido.");
  return {limit,reserve};
 }
 async status():Promise<QuotaStatus>{
  const day=quotaDay(this.clock());
  const [current,old]=await Promise.all([
   this.db.query<{bucket:QuotaBucket;units_used:number;exhausted:boolean}>("select bucket,units_used,exhausted from youtube_quota_buckets where day=$1",[day]),
   this.db.query<{units_used:number;exhausted:boolean}>("select units_used,exhausted from quota_ledger where day=$1",[day])
  ]);
  const legacy=Math.max(0,Number(old.rows[0]?.units_used??0));
  const bucketStatus=(bucket:QuotaBucket):BucketStatus=>{
   const row=current.rows.find(r=>r.bucket===bucket);const {limit,reserve}=this.bounds(bucket);
   const legacyUsed=bucket==="search"?Math.floor(legacy/100):legacy;
   const used=Number(row?.units_used??0)+legacyUsed;
   const blockedByProvider=Boolean(row?.exhausted||old.rows[0]?.exhausted);
   return {used,limit,reserve,available:blockedByProvider?0:Math.max(0,limit-reserve-used),exhausted:blockedByProvider||used>=Math.max(0,limit-reserve),blockedByProvider,legacyUsed};
  };
  return {day,...bucketStatus("general"),search:bucketStatus("search"),estimateOnly:true,legacyAccounting:legacy>0||Boolean(old.rows[0]?.exhausted)};
 }
 async spend(units:number,bucket:QuotaBucket="general",extraReserve=0):Promise<void>{
  if(!Number.isSafeInteger(units)||units<=0||units>2147483647)throw new Error("O consumo de cota deve ser inteiro positivo de até 2147483647.");
  const day=quotaDay(this.clock()),{limit,reserve}=this.bounds(bucket),ceiling=Math.max(0,limit-reserve-extraReserve);
  const legacy=bucket==="search"?"floor(greatest(0,units_used)/100.0)::int":"greatest(0,units_used)";
  const result=await this.db.query<{units_used:number}>(`
   with legacy as (select coalesce((select ${legacy} from quota_ledger where day=$1),0) as used,
      coalesce((select exhausted from quota_ledger where day=$1),false) as blocked)
   insert into youtube_quota_buckets(day,bucket,units_used)
   select $1,$2,$3::int from legacy where not blocked and used::bigint+$3::int<=$4::int
   on conflict(day,bucket) do update set units_used=youtube_quota_buckets.units_used+excluded.units_used
    where not youtube_quota_buckets.exhausted and not(select blocked from legacy)
      and youtube_quota_buckets.units_used::bigint+excluded.units_used+(select used from legacy)<=$4::int
   returning units_used`,[day,bucket,units,ceiling]);
  if(result.rows.length)this.totals[bucket]+=units;
  if(!result.rows.length){
   const s=await this.status(),b=bucket==="search"?s.search:s;
   throw new QuotaExceededError(`Cota ${bucket==="search"?"de buscas":"geral"} indisponível em ${day} (Pacífico): ${b.used}/${b.limit} usados, reserva ${b.reserve}, disponíveis ${b.available}.${b.blockedByProvider?" Bloqueada por resposta da API ou registro legado.":""}`,bucket);
  }
 }
 async markExhausted(bucket:QuotaBucket="general"):Promise<void>{
  await this.db.query(`insert into youtube_quota_buckets(day,bucket,exhausted) values($1,$2,true)
   on conflict(day,bucket) do update set exhausted=true`,[quotaDay(this.clock()),bucket]);
 }
}
