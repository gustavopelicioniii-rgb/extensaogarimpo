import type { CandidateApi, FolderApi, RunApi, SavedResponse, VideoCard } from "@minerador/core";
import { useEffect, useId, useState } from "react";
import { Empty, ErrorBox, Loading, VideoGrid, useTasks } from "./components";
import { api, ApiError, qs } from "./lib";

type Scope = { folderId: number; revision?: number } | { runId: number } | { folders: FolderApi[] };

export function VideoHighlights(scope: Scope) {
  const heading = useId();
  const { version } = useTasks();
  const [selection, setSelection] = useState("saved");
  const [days, setDays] = useState("30");
  const [sort, setSort] = useState("vph");
  const folders = "folders" in scope ? scope.folders : null;
  const active = selection === "saved" || selection === "latest" || folders?.some((f) => String(f.id) === selection) ? selection : "saved";
  const folder = "folderId" in scope ? scope.folderId : active !== "saved" && active !== "latest" ? active : null;
  const run = "runId" in scope ? scope.runId : active === "latest" ? "latest" : null;
  const path = "/api/video-highlights" + qs({ folder, run, days, sort, limit: 8, v: version, revision: "revision" in scope ? scope.revision : null });

  return (
    <section className="section video-highlights" aria-labelledby={heading}>
      <div className="highlight-head">
        <div>
          <h2 id={heading}>Vídeos em alta</h2>
          <p>Compare títulos, thumbnails e desempenho dos vídeos recentes dos canais selecionados.</p>
        </div>
        <div className="highlight-controls">
          {folders && <label>Canais
            <select className="select" value={active} onChange={(event) => setSelection(event.target.value)}>
              <option value="saved">Todos os salvos</option>
              <option value="latest">Última busca por filtros</option>
              {folders.map((f) => <option value={f.id} key={f.id}>{f.name}</option>)}
            </select>
          </label>}
          <label>Publicados nos últimos
            <select className="select" value={days} onChange={(event) => setDays(event.target.value)}>
              {[7, 30, 90, 120].map((n) => <option value={n} key={n}>{n} dias</option>)}
            </select>
          </label>
          <label>Ordenar por
            <select className="select" value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="vph">Views por hora</option>
              <option value="views">Total de views</option>
            </select>
          </label>
        </div>
      </div>
      <HighlightResults key={path} path={path} folder={folder} run={run} days={days} sort={sort} />
    </section>
  );
}

type LegacyScope = { folder: number | string | null; run: number | "latest" | null; days: string; sort: string };

async function legacyHighlights({ folder, run, days, sort }: LegacyScope, isCurrent: () => boolean): Promise<VideoCard[]> {
  let ids: Set<string> | undefined;
  if (folder !== null) {
    const data = await api<SavedResponse>(`/api/saved${qs({ folder, limit: 1000 })}`);
    ids = new Set(data.rows.map((r) => r.channelId));
  } else if (run !== null) {
    const runId = run === "latest"
      ? (await api<{ runs: RunApi[] }>("/api/discovery")).runs.find((r) => r.source?.startsWith("Busca de canais · ") && !r.dryRun && !r.error)?.id
      : run;
    if (!runId) return [];
    const data = await api<{ items: CandidateApi[] }>(`/api/discovery/runs/${runId}`);
    ids = new Set(data.items.filter((r) => r.decision !== "rejected").map((r) => r.channelId));
  }
  if (ids?.size === 0) return [];
  const items: VideoCard[] = [];
  const limit = ids ? 200 : 8;
  for (let offset = 0; items.length < 8 && isCurrent(); offset += limit) {
    const page = await api<{ items: VideoCard[]; total: number }>(`/api/videos${qs({ saved: run === null ? 1 : null, days, sort, shorts: "include", limit, offset })}`);
    items.push(...page.items.filter((v) => !ids || ids.has(v.channelId)));
    if (!page.items.length || offset + limit >= page.total) break;
  }
  return items.slice(0, 8);
}

function HighlightResults({ path, folder, run, days, sort }: LegacyScope & { path: string }) {
  const [data, setData] = useState<VideoCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api<{ items: VideoCard[] }>(path)
      .then((response) => response.items)
      .catch((e: unknown) => {
        if (!(e instanceof ApiError) || e.status !== 404 || !active) throw e;
        return legacyHighlights({ folder, run, days, sort }, () => active);
      })
      .then((items) => { if (active) setData(items); })
      .catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [path, folder, run, days, sort]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading h={140} />;
  if (!data.length) return <Empty title="Nenhum vídeo neste período">
    <p>Experimente um período maior ou escolha outro grupo de canais.</p>
  </Empty>;
  return <VideoGrid items={data} showPace />;
}
