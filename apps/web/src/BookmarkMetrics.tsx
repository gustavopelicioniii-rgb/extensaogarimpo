import { fmtC, fmtDur, fmtAgo, fmtDateTime } from "./lib";
export interface BookmarkMetricData {
  views?: number | null;
  durationSec?: number | null;
  publishedAt?: string | null;
  vph?: number | null;
  vphLifetime?: number | null;
  outlier?: number | null;
  metricsCollectedAt?: string;
  metricsSavedAt?: string;
}
export function BookmarkMetrics({data}:{data:BookmarkMetricData}) {
 const measured=data.vph!=null;
 const pace=data.vph??data.vphLifetime;
 return <div className="bookmark-metrics">
   <dl>
     <div><dt>Visualizações</dt><dd>{data.views==null?"Indisponíveis":fmtC(data.views)}</dd></div>
     <div><dt>Duração</dt><dd>{data.durationSec==null?"Indisponível":fmtDur(data.durationSec)}</dd></div>
     <div><dt>Publicado</dt><dd title={data.publishedAt?fmtDateTime(data.publishedAt):undefined}>{data.publishedAt?fmtAgo(data.publishedAt):"Indisponível"}</dd></div>
     {pace!=null&&<div><dt>{measured?"Ritmo medido":"Média desde a publicação"}</dt><dd>{fmtC(pace)} views/h</dd></div>}
     {data.outlier!=null&&<div><dt>Vs. mediana do canal</dt><dd>{fmtC(data.outlier)}×</dd></div>}
   </dl>
   {data.metricsCollectedAt?<small>Métricas coletadas em {fmtDateTime(data.metricsCollectedAt)}</small>:data.metricsSavedAt?<small>Métricas salvas em {fmtDateTime(data.metricsSavedAt)}</small>:data.views==null?<small>Métricas ainda não registradas neste favorito.</small>:null}
 </div>;
}
