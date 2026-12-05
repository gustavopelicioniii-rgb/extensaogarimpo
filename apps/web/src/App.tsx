import type { MetaApi } from "@minerador/core";
import { BookmarksProvider, BookmarksPage } from "./Bookmarks";
import { createContext, lazy, Suspense, useContext, useEffect, type ReactNode } from "react";
import { ErrorBox, Loading, TaskProvider, useTasks } from "./components";
import { useApi, useRoute } from "./lib";
import { AddedPage, FoundPage, SavedPage, SimilarPage } from "./pages/Base";
import { ChannelFinder, ChannelPage } from "./pages/Channel";
import { ChannelsPage } from "./pages/Channels";
import { DiscoveryPage } from "./pages/Discovery";
import { ResearchPage } from "./research/ResearchPage";
import { OpportunityWorkspace } from "./research/OpportunityWorkspace";
import { CoveragePage } from "./research/CoveragePage";
import { LibraryWorkspace } from "./research/LibraryWorkspace";
import { WatchWorkspace } from "./research/WatchWorkspace";
import { ChannelComparison, SimilarVideoPage } from "./research/ChannelComparison";
import "./research/workbench.css";
import { NxShell } from "./nx/Shell";
import { ChannelsFinder } from "./nx/ChannelsFinder";
import { ChannelTracker, NicheDecks, NicheOverview } from "./nx/NichePages";
import { LookalikePage } from "./nx/Lookalike";
import { FreeTools, ThumbTester } from "./nx/HubPages";
import { Home } from "./nx/Home";
import { FolderPage, FoldersPage } from "./pages/Folders";
import { MoldsPage } from "./pages/Molds";
import { ProductionPage } from "./pages/Production";
import { NichesPage } from "./pages/Niches";
import { MonetizationPage } from "./pages/Earnings";
import { ThumbSimilarPage } from "./pages/ThumbSimilar";
import { RulesPage } from "./pages/Rules";
import { BlockedPage } from "./pages/Blocked";
import { TodayPage } from "./pages/Today";
import { SearchPage } from "./pages/Search";
import { SettingsPage } from "./pages/Settings";
import { VideosPage } from "./pages/Videos";

const CreatorTools = lazy(() => import("./nx/CreatorTools").then((m) => ({ default: m.CreatorTools })));

const MetaCtx = createContext<{ meta: MetaApi; reloadMeta: () => void } | null>(null);
export const useMeta = () => useContext(MetaCtx)!;

function Page() {
  const route = useRoute();
  const { version } = useTasks();
  const { reloadMeta } = useMeta();
  // Tarefa terminou: nichos/pastas podem ter mudado.
  useEffect(() => {
    reloadMeta();
  }, [version, reloadMeta]);
  // Chaves obrigatórias: scrollTo devolve uma Promise em navegadores recentes, e o React
  // trataria esse retorno como função de limpeza.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.path]);

  const p = route.path;
  if (p === "/") return <Home />;
  if (p === "/hoje") return <TodayPage />;
  if (p === "/nicho") return <NicheOverview />;
  if (p.startsWith("/nicho/canais/")) return <ChannelsFinder key={p} route={route} kind={p.slice("/nicho/canais/".length)} />;
  if (p === "/nicho/decks") return <NicheDecks />;
  if (p === "/nicho/rastreador") return <ChannelTracker />;
  if (p === "/nicho/parecidos") return <LookalikePage route={route} />;
  if (p === "/extensao") return <SettingsPage section={null} extension />;
  if (p === "/extensao/testador") return <ThumbTester />;
  if (p === "/extensao/recursos") return <Suspense fallback={<Loading />}><CreatorTools route={route} /></Suspense>;
  if (p === "/ferramentas") return <FreeTools />;
  if (p === "/oportunidades") return <OpportunityWorkspace />;
  if (p === "/monetizacao") return <MonetizationPage />;
  if (p === "/capas-parecidas") return <ThumbSimilarPage route={route} />;
  if (p === "/cobertura") return <CoveragePage />;
  if (p === "/comparar-canais") return <ChannelComparison route={route} />;
  if (p === "/referencias") return <SimilarVideoPage route={route} />;
  if (p === "/biblioteca") return <LibraryWorkspace />;
  if (p === "/acompanhar") return <WatchWorkspace route={route} />;
  if (p === "/configuracoes") return <SettingsPage section={route.params.get("secao")} />;
  if (p === "/analise") return <ChannelFinder key={route.params.get("q")} />;
  if (p === "/buscar") return <SearchPage key={route.params.get("q")} query={route.params.get("q")?.trim() ?? ""} />;
  if (p === "/videos") return <VideosPage key={p} route={route} />;
  if (p === "/canais") return <ChannelsPage route={route} />;
  if (p.startsWith("/canal/") && p.endsWith("/parecidos")) return <SimilarPage key={p} id={decodeURIComponent(p.slice(7, -10))} route={route} />;
  if (p.startsWith("/canal/")) return <ChannelPage key={p} id={decodeURIComponent(p.slice(7))} />;
  if (p === "/salvos") return <SavedPage route={route} />;
  if (p === "/favoritos") return <BookmarksPage />;
  if (p === "/acharam") return <FoundPage route={route} />;
  if (p === "/entraram") return <AddedPage route={route} />;
  if (p === "/meus-outliers")
    return (
      <VideosPage
        key={p}
        route={route}
        preset={{ saved: true, eyebrow: "A minha base", title: "Meus outliers", lede: "Os vídeos que mais passaram do normal nos canais que você salvou nas pastas." }}
      />
    );
  if (p === "/sem-rosto")
    return (
      <VideosPage
        key={p}
        route={route}
        preset={{ faceless: true, eyebrow: "Caçar", title: "Outliers sem rosto", lede: "Vídeos de canais sem rosto que passaram muito do normal do próprio canal." }}
      />
    );
  if (p === "/nichos") return <NichesPage />;
  if (p === "/moldes") return <MoldsPage route={route} />;
  if (p === "/thumbs" || p === "/transcricao") return <ProductionPage key={p} route={route} mode={p === "/thumbs" ? "thumbs" : "transcricao"} />;
  if (p === "/pastas") return <FoldersPage />;
  if (p.startsWith("/pastas/")) return <FolderPage id={Number(p.slice(8))} />;
  if (p === "/descoberta/historico" || (p === "/descoberta" && route.params.has("run"))) return <DiscoveryPage route={route} />;
  if (p === "/descoberta") return <ResearchPage route={route} />;
  if (p === "/regras") return <RulesPage />;
  if (p === "/bloqueados") return <BlockedPage />;
  return <ErrorBox error="Página não encontrada." />;
}

export function App() {
  const { data: meta, error, reload } = useApi<MetaApi>("/api/meta");
  if (error) {
    return (
      <div className="main">
        <ErrorBox error={`${error}. O servidor está rodando? (npm run serve)`} />
      </div>
    );
  }
  if (!meta) {
    return (
      <div className="main">
        <Loading />
      </div>
    );
  }
  return (
    <MetaCtx.Provider value={{ meta, reloadMeta: reload }}>
      <TaskProvider>
      <BookmarksProvider>
        <NxShell meta={meta}>
          <Page />
        </NxShell>
      </BookmarksProvider></TaskProvider>
    </MetaCtx.Provider>
  );
}

export function PageHead({ eyebrow, title, lede, actions }: { eyebrow: string; title: ReactNode; lede?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {actions && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{actions}</div>}
    </header>
  );
}


