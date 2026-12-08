import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  ChartNoAxesCombined,
  FileText,
  GitBranch,
  Network,
  Quote,
  Sparkles,
} from "lucide-react";
import { TestimonialCarousel } from "@/components/about/testimonial-carousel";
import { Topbar } from "@/components/layout/topbar";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "About BiblioNova",
  description:
    "Explore BiblioNova: an AI-assisted workspace for bibliometric analysis, research discovery and evidence-linked academic report drafting.",
};

const CAPABILITIES = [
  {
    icon: ChartNoAxesCombined,
    title: "Understand the research landscape",
    description:
      "Explore publication trends, citation patterns and leading contributors to understand how a field has developed.",
  },
  {
    icon: Network,
    title: "Connect ideas and communities",
    description:
      "Investigate keyword relationships, citation networks and thematic clusters to see how research topics connect.",
  },
  {
    icon: Sparkles,
    title: "Develop a research direction",
    description:
      "Use AI-assisted synthesis to examine emerging themes, potential research gaps and recommendations grounded in your analysis.",
  },
  {
    icon: FileText,
    title: "Turn evidence into a draft",
    description:
      "Build a research report chapter by chapter, review the writing and references, and export your work to PDF or Word.",
  },
];

const WORKFLOW = [
  {
    title: "Bring your literature",
    description:
      "Discover publications or upload bibliographic records, then define the research question you want to explore.",
  },
  {
    title: "Explore the evidence",
    description:
      "Inspect the analysis, follow linked papers and examine the patterns behind each finding.",
  },
  {
    title: "Shape your report",
    description:
      "Choose a chapter or generate Chapters 1–3, then refine the draft with your own interpretation and academic judgement.",
  },
];

export default function AboutPage() {
  return (
    <div className="min-h-svh">
      <Topbar breadcrumb={[{ label: "About" }]} />
      <main className="mx-auto max-w-6xl space-y-12 px-4 py-8 md:space-y-16 md:px-8 md:py-12">
        <header className="relative isolate overflow-hidden rounded-3xl border border-border bg-card px-6 py-10 sm:px-10 lg:px-12 lg:py-14">
          <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 -z-10 size-96 rounded-full bg-primary/10 blur-3xl" />
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">About BiblioNova</p>
          <div className="mt-6 grid gap-10 lg:grid-cols-[1.4fr_1fr] lg:items-end">
            <div>
              <h1 className="max-w-2xl font-editorial text-4xl leading-[1.15] tracking-tight sm:text-5xl lg:text-6xl">
                From a collection of papers to a clearer research direction.
              </h1>
              <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground">
                BiblioNova brings bibliometric analysis, AI-assisted insights and
                academic report drafting into one research workspace. Understand
                your literature, examine the evidence and develop your next study
                with greater clarity.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/analyze" className={buttonVariants({ size: "lg" })}>
                  Start an analysis <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
                <Link href="/discover" className={buttonVariants({ variant: "outline", size: "lg" })}>
                  Discover literature
                </Link>
              </div>
            </div>
            <aside className="rounded-2xl border border-border bg-background/80 p-6">
              <BookOpen aria-hidden="true" className="size-6 text-primary" strokeWidth={1.5} />
              <h2 className="mt-4 text-lg font-semibold">Built around your research question</h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Start with a goal. BiblioNova coordinates specialist agents to
                analyse your literature and help connect quantitative patterns
                with questions worth investigating.
              </p>
              <p className="mt-5 border-t border-border pt-4 text-xs leading-5 text-muted-foreground">
                Developed as a Final Year Project at Universiti Teknologi MARA.
              </p>
            </aside>
          </div>
        </header>

        <section aria-labelledby="capabilities-heading">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">The workspace</p>
          <h2 id="capabilities-heading" className="mt-3 font-editorial text-3xl tracking-tight sm:text-4xl">See the field. Find your focus.</h2>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground">
            Move between the big picture and the individual papers that support it,
            with tools for exploration, interpretation and writing.
          </p>
          <div className="mt-7 grid gap-4 sm:grid-cols-2">
            {CAPABILITIES.map(({ icon: Icon, title, description }) => (
              <article key={title} className="surface-raised rounded-2xl p-6">
                <Icon aria-hidden="true" className="size-5 text-primary" strokeWidth={1.5} />
                <h3 className="mt-5 text-base font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="workflow-heading" className="border-y border-border py-9">
          <div className="flex items-center gap-3">
            <GitBranch aria-hidden="true" className="size-5 shrink-0 text-primary" />
            <h2 id="workflow-heading" className="font-editorial text-3xl tracking-tight">One connected research workflow</h2>
          </div>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            {WORKFLOW.map((step, index) => (
              <li key={step.title}>
                <span aria-hidden="true" className="font-mono text-xs text-primary">0{index + 1}</span>
                <h3 className="mt-3 text-base font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.description}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="reports-heading" className="grid gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:gap-12">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Research report generation</p>
            <h2 id="reports-heading" className="mt-3 font-editorial text-3xl tracking-tight sm:text-4xl">A structured starting point for academic writing.</h2>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">
              Generate individual chapters from your research materials or work
              through a combined draft. Source-linked writing, APA 7 citations
              and an editable report workspace help you review and develop the result.
            </p>
            <Link href="/reports" className="mt-5 inline-flex items-center gap-2 rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
              Open report generation <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            {[
              { chapter: "01", title: "Introduction", detail: "Establish the background, research problem, objectives and scope." },
              { chapter: "02", title: "Literature review", detail: "Synthesise relevant studies, examine themes and develop the research gap." },
              { chapter: "03", title: "Methodology", detail: "Develop the proposed research approach with supporting citations and a methodology infographic." },
            ].map(({ chapter, title, detail }) => (
              <div key={chapter} className="flex gap-5 border-b border-border p-6 last:border-b-0">
                <span aria-hidden="true" className="pt-1 font-mono text-xs text-muted-foreground">{chapter}</span>
                <div>
                  <h3 className="text-base font-semibold">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <TestimonialCarousel />

        <section aria-labelledby="responsibility-heading" className="rounded-2xl border border-primary/20 bg-primary/5 p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <Quote aria-hidden="true" className="size-5 shrink-0 text-primary" />
            <h2 id="responsibility-heading" className="text-lg font-semibold">Research judgement stays with you</h2>
          </div>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-muted-foreground">
            BiblioNova supports the research process; its output needs your review.
            Findings depend on the coverage and quality of the records you provide.
            Bibliographic metadata and abstracts do not replace reading the full
            paper. Check generated claims and references against the original
            sources, confirm that the methodology fits your study, and follow your
            institution&apos;s requirements before submitting any report.
          </p>
        </section>
      </main>
    </div>
  );
}
