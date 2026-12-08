"use client";

import * as React from "react";
import { use } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  BarChart3,
  BookOpen,
  CalendarRange,
  ArrowLeft,
  ArrowRight,
  Download,
  GalleryVerticalEnd,
  PanelsTopLeft,
  ChevronDown,
  ChevronUp,
  FileText,
  Users,
} from "lucide-react";
import { Topbar } from "@/components/layout/topbar";
import { SectionNav } from "@/components/section-nav";
import { StatCard } from "@/components/stat-card";
import { GapCard } from "@/components/gap-card";
import { ClusterCard } from "@/components/cluster-card";
import { RecommendationCard } from "@/components/recommendation-card";
import { NotRunPlaceholder } from "@/components/not-run-placeholder";
import { NetworkGraph } from "@/components/network-graph";
import { CollaborationSection } from "@/components/collaboration-section";
import { WordCloud } from "@/components/word-cloud";
import { ChatDrawer } from "@/components/chat-drawer";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { DashboardTour, type TourStep } from "@/components/onboarding/dashboard-tour";
import { McpLogLine } from "@/components/mcp-log-line";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import {
  PublicationTrendChart,
  CitationsBarChart,
} from "@/components/charts/publication-trend-chart";
import { ClusterScatterChart } from "@/components/charts/cluster-scatter-chart";
import { CLUSTER_THEMES as SCIENCE_MAPPING_CLUSTER_LABELS } from "@/lib/mock/network";
import { MOCK_CHAT_PAIRS } from "@/lib/mock/chat";
import { assignClustersByComponent } from "@/lib/graph-cluster";
import { api, downloadAnalysisOverview } from "@/lib/api";
import { FeatureLock } from "@/components/billing/feature-lock";
import { usePlanAccess } from "@/lib/use-plan-access";
import { useAuth } from "@/components/auth/auth-provider";
import type {
  AgentEvent,
  AnalysisResult,
  BibliometricAnalystResult,
  CocitationAnalysis,
  InsightsReportingResult,
  ResearchAdvisorResult,
  ScienceMappingResult,
  SessionDetail,
  TextMiningResult,
} from "@/lib/types";

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "trends", label: "Publication Trends", agent: "bibliometric_analyst" },
  { id: "science-mapping", label: "Science Mapping", agent: "science_mapping" },
  { id: "clusters", label: "Semantic Clusters", agent: "text_mining" },
  { id: "gaps", label: "Gaps & Future Research" },
  { id: "report", label: "Report" },
  { id: "activity-log", label: "Activity Log" },
] as const;

const TOUR_STEPS: TourStep[] = [
  {
    id: "overview",
    title: "Overview",
    description: "Corpus stats and the Coordinator's executive summary, at a glance.",
  },
  {
    id: "trends",
    title: "Publication trends",
    description:
      "Publications and citations per year, plus top authors and journals — shown only if the Bibliometric Analyst was activated for your goal.",
  },
  {
    id: "science-mapping",
    title: "Science mapping",
    description:
      "Interactive keyword co-occurrence and co-citation networks. Drag nodes, scroll to zoom, and hover for detail.",
  },
  {
    id: "clusters",
    title: "Semantic clusters",
    description:
      "GMM clusters over sentence embeddings, plus a keyword-frequency word cloud, if Text Mining ran.",
  },
  {
    id: "gaps",
    title: "Gaps & future research",
    description:
      "Each evidence-backed gap is paired with a research recommendation, three reasons to investigate it, and a suggested methodology.",
  },
  {
    id: "report",
    title: "Report",
    description: "Create an editable Chapters 1–2 research proposal from this completed analysis.",
  },
  {
    id: "activity-log",
    title: "Activity log",
    description: "Every agent transition and MCP tool call made during this run, for full transparency.",
  },
];

export default function ResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const access = usePlanAccess();
  const { user, ready } = useAuth();
  const { resolvedTheme } = useTheme();
  const mode: "light" | "dark" = resolvedTheme === "light" ? "light" : "dark";

  const [session, setSession] = React.useState<SessionDetail | null>(null);
  const [results, setResults] = React.useState<AnalysisResult[]>([]);
  const [events, setEvents] = React.useState<AgentEvent[]>([]);
  const [logOpen, setLogOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState("");
  const [viewMode, setViewMode] = React.useState<"scroll" | "pages">("scroll");
  const [activeSection, setActiveSection] = React.useState<string>("overview");
  const [downloading, setDownloading] = React.useState(false);
  const [downloadError, setDownloadError] = React.useState("");

  React.useEffect(() => {
    if (loading || viewMode !== "scroll") return;
    const observer = new IntersectionObserver(entries => {
      const visible = entries.find(entry => entry.isIntersecting);
      if (visible) setActiveSection(visible.target.id);
    }, { rootMargin: "-15% 0px -65% 0px" });
    SECTIONS.forEach(section => {
      const element = document.getElementById(section.id);
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, [loading, viewMode]);

  React.useEffect(() => {
    if (!ready) return;
    Promise.all([api.getSession(id), api.getSessionResults(id), api.getSessionEvents(id)]).then(
      ([s, r, e]) => {
        setSession(s);
        setLoadError("");
        setResults(r);
        setEvents(e);
        setLoading(false);
      }
    ).catch(() => {
      setLoadError("This session is unavailable. Sign in to its account, or return using the browser where you started it.");
      setLoading(false);
    });
  }, [id, ready, user?.id]);

  if (loadError) return <div role="alert" className="mx-auto max-w-xl space-y-4 p-8"><h1 className="text-xl font-semibold">Session unavailable</h1><p className="text-sm text-muted-foreground">{loadError}</p><Button onClick={() => router.push("/analyze")}>Start a new analysis</Button></div>;

  if (loading || !session) {
    return (
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-8 md:px-6">
        <Skeleton className="h-8 w-2/3" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  const activated = new Set(session.routing_decision?.activated ?? []);
  const availableSections = SECTIONS.filter(s => !("agent" in s) || activated.has(s.agent));
  const pageIndex = Math.max(0, availableSections.findIndex(s => s.id === activeSection));
  const currentSection = availableSections[pageIndex].id;
  function selectSection(sectionId: string) {
    setActiveSection(sectionId);
    window.history.replaceState(null, "", `#${sectionId}`);
    requestAnimationFrame(() => document.getElementById(viewMode === "pages" ? "analysis-content" : sectionId)?.scrollIntoView({ block: "start" }));
  }
  function visible(sectionId: string) { return viewMode === "scroll" || currentSection === sectionId; }
  async function downloadOverview() {
    setDownloading(true); setDownloadError("");
    try { await downloadAnalysisOverview(id); }
    catch (e) { setDownloadError(e instanceof Error ? e.message : "Could not download the PDF. Try again."); }
    finally { setDownloading(false); }
  }
  const resultByAgent = Object.fromEntries(results.map((r) => [r.agent_name, r.result_json]));
  const bibliometric = resultByAgent.bibliometric_analyst as BibliometricAnalystResult | undefined;
  const scienceMapping = resultByAgent.science_mapping as ScienceMappingResult | undefined;
  const textMining = resultByAgent.text_mining as TextMiningResult | undefined;
  const insights = resultByAgent.insights_reporting as InsightsReportingResult | undefined;
  const advisor = resultByAgent.research_advisor as ResearchAdvisorResult | undefined;

  const recommendationsByGap = new Map((advisor?.recommendations ?? []).map((rec) => [rec.addresses_gap_id, rec]));
  const gapIds = new Set((insights?.gaps ?? []).map((gap) => gap.id));
  const unpairedRecommendations = (advisor?.recommendations ?? []).filter((rec) => !gapIds.has(rec.addresses_gap_id));

  async function handleRename(name: string) {
    const updated = await api.renameSession(id, name);
    setSession(updated);
  }
  function openReport() {
    router.push(`/reports?analysis=${encodeURIComponent(id)}`);
  }

  return (
    <div className="pb-16">
      <Topbar
        breadcrumb={[{ label: "Sessions", href: "/sessions" }]}
        sessionName={session.name}
        onSessionNameChange={handleRename}
        status={session.status}
        right={<><DashboardTour steps={TOUR_STEPS} onStart={() => setViewMode("scroll")} /><Button variant="outline" size="sm" disabled={downloading || !access.has("reports")} onClick={downloadOverview}><Download className="size-3.5" />{downloading ? "Preparing PDF…" : "Download overview PDF"}</Button></>}
      />
      <SectionNav
        activeId={viewMode === "pages" ? currentSection : activeSection}
        onSelect={selectSection}
        items={SECTIONS.map((s) => ({
          id: s.id,
          label: s.label,
          disabled: "agent" in s && !activated.has(s.agent),
        }))}
      />

      <div id="analysis-content" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-6 md:px-6">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">{viewMode === "pages" ? `${pageIndex + 1} of ${availableSections.length} · ${availableSections[pageIndex].label}` : "Your analysis, at a glance"}</p>
          <div role="group" aria-label="Analysis view" className="inline-flex rounded-full border bg-muted/50 p-1">
            {([{ value: "scroll", label: "Scroll view", icon: GalleryVerticalEnd }, { value: "pages", label: "Page by page", icon: PanelsTopLeft }] as const).map(option => <button key={option.value} type="button" aria-pressed={viewMode === option.value} onClick={() => setViewMode(option.value)} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring ${viewMode === option.value ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}><option.icon aria-hidden="true" className="size-3.5" />{option.label}</button>)}
          </div>
        </div>
        {downloadError && <p role="alert" className="mb-6 text-sm text-destructive">{downloadError}</p>}
        <div className="space-y-12">
        {/* Overview */}
        {visible("overview") && <section id="overview" className="scroll-mt-24 space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <StatCard
              label="Publications"
              value={session.corpus_stats.valid_count.toLocaleString()}
              icon={BookOpen}
            />
            {bibliometric?.citation_analysis && (
              <>
                <StatCard
                  label="Citations"
                  value={bibliometric.citation_analysis.total_citations.toLocaleString()}
                  icon={BarChart3}
                />
                <StatCard
                  label="Avg. citations/paper"
                  value={bibliometric.citation_analysis.average_citations_per_paper.toFixed(1)}
                  icon={BarChart3}
                />
              </>
            )}
            <StatCard
              label="Active years"
              value={
                session.corpus_stats.year_min && session.corpus_stats.year_max
                  ? `${session.corpus_stats.year_min}–${session.corpus_stats.year_max}`
                  : "—"
              }
              icon={CalendarRange}
            />
            <StatCard
              label="Unique authors"
              value={session.corpus_stats.unique_authors.toLocaleString()}
              icon={Users}
            />
          </div>
          {session.executive_summary && (
            <div className="surface-raised rounded-xl p-5">
              <h2 className="mb-2 text-sm font-medium text-foreground">Executive Summary</h2>
              <p className="text-sm text-muted-foreground">{session.executive_summary}</p>
            </div>
          )}
        </section>}

        {/* Publication Trends */}
        {visible("trends") && <section id="trends" className="scroll-mt-24 space-y-4">
          <h2 className="text-lg font-semibold">Publication Trends</h2>
          {!activated.has("bibliometric_analyst") || !bibliometric ? (
            <NotRunPlaceholder
              reason={session.routing_decision?.skipped.find(
                (s) => s.agent === "bibliometric_analyst"
              )?.reason}
            />
          ) : (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2">
                {bibliometric.publication_trend && (
                  <div className="surface-raised rounded-xl p-4">
                    <h3 className="font-editorial text-sm mb-2 font-medium tracking-wide text-muted-foreground">
                      Publications per year
                    </h3>
                    <PublicationTrendChart
                      years={bibliometric.publication_trend.years}
                      values={bibliometric.publication_trend.publications_per_year}
                      mode={mode}
                    />
                  </div>
                )}
                {bibliometric.publication_trend && (
                  <div className="surface-raised rounded-xl p-4">
                    <h3 className="font-editorial text-sm mb-2 font-medium tracking-wide text-muted-foreground">
                      Citations per year
                    </h3>
                    <CitationsBarChart
                      years={bibliometric.publication_trend.years}
                      values={bibliometric.publication_trend.citations_per_year}
                      mode={mode}
                    />
                  </div>
                )}
              </div>

              {bibliometric.citation_analysis && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <RankTable
                    title="Top authors"
                    rows={bibliometric.citation_analysis.top_authors.map((a) => ({
                      name: a.author,
                      citations: a.total_citations,
                      count: a.publication_count,
                    }))}
                  />
                  <RankTable
                    title="Top journals"
                    rows={bibliometric.citation_analysis.top_journals.map((j) => ({
                      name: j.journal,
                      citations: j.total_citations,
                      count: j.publication_count,
                    }))}
                  />
                </div>
              )}

              {bibliometric.coauthorship_network_analysis && (
                <div>
                  <h3 className="font-editorial text-sm mb-2 font-medium tracking-wide text-muted-foreground">
                    Collaboration
                  </h3>
                  <CollaborationSection
                    data={bibliometric.coauthorship_network_analysis}
                    mode={mode}
                  />
                </div>
              )}
            </div>
          )}
        </section>}

        {/* Science Mapping */}
        {visible("science-mapping") && <section id="science-mapping" className="scroll-mt-24 space-y-4">
          <h2 className="text-lg font-semibold">Science Mapping</h2>
          {!scienceMapping && access.ready && !access.has("science_mapping") && <FeatureLock title="Science mapping is locked" />}
          {!activated.has("science_mapping") || !scienceMapping ? (
            <NotRunPlaceholder
              reason={
                session.routing_decision?.skipped.find((s) => s.agent === "science_mapping")
                  ?.reason
              }
            />
          ) : (
            (() => {
              const networkTabs = [
                scienceMapping.co_occurrence_analysis && {
                  value: "co_occurrence",
                  label: "Co-occurrence",
                },
                scienceMapping.cocitation_analysis && { value: "cocitation", label: "Co-citation" },
                scienceMapping.bibliographic_coupling_analysis && {
                  value: "coupling",
                  label: "Bibliographic coupling",
                },
              ].filter((t): t is { value: string; label: string } => Boolean(t));

              if (networkTabs.length === 0) return null;

              return (
                <Tabs defaultValue={networkTabs[0].value}>
                  <TabsList>
                    {networkTabs.map((t) => (
                      <TabsTrigger key={t.value} value={t.value}>
                        {t.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>

                  {scienceMapping.co_occurrence_analysis && (
                    <TabsContent value="co_occurrence">
                      <NetworkGraph
                        mode={mode}
                        clusterLabels={[...SCIENCE_MAPPING_CLUSTER_LABELS]}
                        nodes={scienceMapping.co_occurrence_analysis.nodes.map((n) => ({
                          id: n.id,
                          label: n.label,
                          value: n.frequency,
                          cluster: n.cluster,
                        }))}
                        links={scienceMapping.co_occurrence_analysis.edges}
                      />
                    </TabsContent>
                  )}
                  {scienceMapping.cocitation_analysis && (
                    <TabsContent value="cocitation">
                      <PaperNetworkView data={scienceMapping.cocitation_analysis} mode={mode} />
                    </TabsContent>
                  )}
                  {scienceMapping.bibliographic_coupling_analysis && (
                    <TabsContent value="coupling">
                      <PaperNetworkView
                        data={scienceMapping.bibliographic_coupling_analysis}
                        mode={mode}
                      />
                    </TabsContent>
                  )}
                </Tabs>
              );
            })()
          )}
        </section>}

        {/* Semantic Clusters */}
        {visible("clusters") && <section id="clusters" className="scroll-mt-24 space-y-4">
          {!textMining && access.ready && !access.has("text_mining") && <FeatureLock title="Semantic clustering is locked" />}
          <h2 className="text-lg font-semibold">Semantic Clusters</h2>
          {!activated.has("text_mining") || !textMining ? (
            <NotRunPlaceholder
              reason={
                session.routing_decision?.skipped.find((s) => s.agent === "text_mining")?.reason
              }
            />
          ) : (
            <div className="space-y-6">
              <div>
                <h3 className="font-editorial text-sm mb-2 font-medium tracking-wide text-muted-foreground">
                  Keyword overview
                </h3>
                <WordCloud
                  clusters={textMining.clusters}
                  mode={mode}
                  terms={scienceMapping?.co_occurrence_analysis?.keyword_frequencies?.terms
                    ?? scienceMapping?.co_occurrence_analysis?.nodes.map(node => ({
                      term: node.label, document_frequency: node.frequency,
                    }))}
                />
              </div>
              <div className="surface-raised rounded-xl p-4">
                <h3 className="font-editorial text-sm mb-2 font-medium tracking-wide text-muted-foreground">
                  Embedding space (PCA projection)
                </h3>
                {textMining.projection?.points.length ? <>
                  <ClusterScatterChart
                    points={textMining.projection.points}
                    clusters={textMining.clusters}
                    mode={mode}
                  />
                  <p className="mt-3 text-xs leading-5 text-muted-foreground">
                    {textMining.projection.points.length} papers · One point per paper, coloured by its cluster in the original embedding space.
                    {" "}The two PCA components retain {(100 * textMining.projection.explained_variance_ratio.reduce((sum, v) => sum + v, 0)).toFixed(1)}% of embedding variance.
                    {" "}This projection loses information; visual gaps do not establish research gaps. Identical positions can overlap.
                  </p>
                </> : <p className="py-8 text-sm text-muted-foreground">No saved embedding coordinates are available for this analysis. Run a new analysis to generate a projection from your papers.</p>}
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {textMining.clusters.map((cluster) => (
                  <ClusterCard key={cluster.cluster_id} cluster={cluster} mode={mode} />
                ))}
              </div>
            </div>
          )}
        </section>}

        {/* Research Gaps */}
        {visible("gaps") && <section id="gaps" className="scroll-mt-24 space-y-4">
          <h2 className="text-lg font-semibold">Research Gaps &amp; Recommended Future Research</h2>
          <p className="text-sm text-muted-foreground">Explore each gap together with its proposed research direction and methodology.</p>
          {!insights ? (
            access.ready && !access.has("insights_reporting") ? <FeatureLock title="Research gaps and recommendations are locked" /> : <NotRunPlaceholder />
          ) : (
            <div className="space-y-3">
              {insights.gaps.map((gap, i) => (
                <GapCard key={gap.id} gap={gap} index={i + 1} recommendation={recommendationsByGap.get(gap.id)} analysisId={id} recommendationIndex={advisor?.recommendations.findIndex(rec => rec.addresses_gap_id === gap.id)} />
              ))}
            </div>
          )}
        {unpairedRecommendations.length > 0 && <div className="space-y-3">
          <p className="text-sm text-muted-foreground">These saved recommendations have no matching gap in this analysis.</p>
          {unpairedRecommendations.map((rec, i) => <RecommendationCard key={i} recommendation={rec} analysisId={id} recommendationIndex={advisor?.recommendations.indexOf(rec)} />)}
        </div>}
        </section>}

        {/* Report */}
        {visible("report") && <section id="report" className="scroll-mt-24 space-y-4">
          <h2 className="text-lg font-semibold">Report</h2>
          {!access.has("reports") ? <FeatureLock title="Report generation is locked" /> : <div className="surface-raised flex items-center gap-4 rounded-xl p-4">
            <div className="flex size-14 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground">
              <FileText className="size-6" strokeWidth={1.5} />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-foreground">
                Research Proposal Chapters 1–2
              </p>
              <p className="text-xs text-muted-foreground">
                Use this analysis and its recommendations to write an editable research proposal.
              </p>
            </div>
            <Button onClick={openReport}>
              <FileText className="size-4" />
              Generate Chapters 1–2
            </Button>
          </div>}
        </section>}

        {/* Activity Log — the full persisted event trace (agent starts/skips/
            completions plus every genuine MCP tools/list & tools/call), kept
            around after the run finishes since it's also the thesis
            evaluation data, not just a live-progress artifact. */}
        {visible("activity-log") && <section id="activity-log" className="scroll-mt-24 space-y-4">
          <h2 className="text-lg font-semibold">Activity Log</h2>
          <div className="surface-raised rounded-xl">
            <button
              onClick={() => setLogOpen((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-muted-foreground"
            >
              {events.length} event{events.length === 1 ? "" : "s"} recorded for this session
              {logOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </button>
            {logOpen && (
              <div className="max-h-96 space-y-1 overflow-y-auto border-t px-4 py-3">
                {events.map((event, i) => (
                  <McpLogLine key={i} event={event} />
                ))}
              </div>
            )}
          </div>
        </section>}
        </div>
        {viewMode === "pages" && <nav aria-label="Analysis pages" className="mt-10 flex items-center justify-between gap-3 border-t pt-5">
          <Button variant="outline" disabled={pageIndex === 0} onClick={() => selectSection(availableSections[pageIndex - 1].id)}><ArrowLeft className="size-4" />Previous</Button>
          <span aria-live="polite" className="text-xs text-muted-foreground">{pageIndex + 1} / {availableSections.length}</span>
          <Button variant="outline" disabled={pageIndex === availableSections.length - 1} onClick={() => selectSection(availableSections[pageIndex + 1].id)}>Next<ArrowRight className="size-4" /></Button>
        </nav>}
      </div>

      {access.has("chat") ? <ChatDrawer sessionId={id} suggestedQuestions={MOCK_CHAT_PAIRS.map((p) => p.question)} /> : <div className="mx-auto max-w-7xl px-4"><FeatureLock title="AI research chat is locked" /></div>}
    </div>
  );
}

// Shared by co-citation and bibliographic coupling — both are paper-to-paper
// networks with the identical {nodes, edges, note?} shape and neither carries
// semantic cluster labels from its MCP tool, so both are clustered from the
// network's own structure, same as VOSviewer does.
function PaperNetworkView({
  data,
  mode,
}: {
  data: CocitationAnalysis;
  mode: "light" | "dark";
}) {
  if (data.note) {
    return <NotRunPlaceholder reason={data.note} />;
  }
  const clusterByNode = assignClustersByComponent(data.nodes, data.edges);
  const clusterCount = new Set(clusterByNode.values()).size;
  return (
    <NetworkGraph
      mode={mode}
      clusterLabels={Array.from({ length: clusterCount }, (_, i) => `Cluster ${i + 1}`)}
      nodes={data.nodes.map((n) => ({
        id: n.id,
        label: n.title,
        value: n.times_cited,
        cluster: clusterByNode.get(n.id) ?? 0,
      }))}
      links={data.edges}
    />
  );
}

function RankTable({
  title,
  rows,
}: {
  title: string;
  rows: { name: string; citations: number; count: number }[];
}) {
  return (
    <div className="surface-raised rounded-xl p-4">
      <h3 className="font-editorial text-sm mb-2 font-medium tracking-wide text-muted-foreground">
        {title}
      </h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead className="text-right">Papers</TableHead>
            <TableHead className="text-right">Citations</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(0, 10).map((row) => (
            <TableRow key={row.name}>
              <TableCell className="max-w-40 truncate text-xs">{row.name}</TableCell>
              <TableCell className="text-right font-mono-tabular text-xs">{row.count}</TableCell>
              <TableCell className="text-right font-mono-tabular text-xs">
                {row.citations.toLocaleString()}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
