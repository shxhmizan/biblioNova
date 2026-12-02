import { NewAnalysisWorkspace } from "@/components/new-analysis-workspace";

export const metadata = { title: "Discover papers | BiblioNova" };

export default async function DiscoverPage({ searchParams }: {
  searchParams: Promise<{ query?: string | string[] }>;
}) {
  const { query } = await searchParams;
  const initialQuery = typeof query === "string" ? query.slice(0, 500) : "";
  return <NewAnalysisWorkspace key={initialQuery} initialMode="search" initialQuery={initialQuery} />;
}
